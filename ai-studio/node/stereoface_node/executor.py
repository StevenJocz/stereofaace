from __future__ import annotations

import logging
import random
import shutil
import threading
import time
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Optional

import numpy as np

from . import audio, gpu
from .client import ServerClient
from .config import Settings
from .contracts import Cancelled, ClaimedJob, JobError, TtsParams
from .models import ModelLoadError, ModelManager
from .providers.base import SynthRequest
from .text import split_sentences

log = logging.getLogger("stereoface.executor")
Progress = Callable[[int, str], None]


@dataclass
class Variant:
    index: int
    seed: int
    wav: Path
    mp3: Path
    seconds: float
    lufs: Optional[float]
    true_peak_db: float


class Executor:
    def __init__(self, settings: Settings, manager: ModelManager, client: Optional[ServerClient] = None):
        self.s = settings
        self.manager = manager
        self.client = client
        self._ffmpeg: Optional[str] = None

    @property
    def ffmpeg(self) -> str:
        if self._ffmpeg is None:
            self._ffmpeg = audio.find_ffmpeg(self.s.ffmpeg_path)
        return self._ffmpeg

    # ------------------------------------------------------------------ síntesis (usable sin servidor)
    def produce(self, provider_id: str, params: TtsParams, voice_name: str, defaults: dict[str, float],
                reference: Optional[Path], work: Path, cancel: threading.Event, progress: Progress,
                style_ref: Optional[Path] = None) -> tuple[list[Variant], dict]:
        def check() -> None:
            if cancel.is_set():
                raise Cancelled()

        check()
        progress(2, "Cargando modelo")
        t_load = time.perf_counter()
        try:
            with self.manager.lock:
                provider = self.manager.acquire(provider_id)
                load_s = time.perf_counter() - t_load
                gpu.reset_vram_peak()
                check()

                sentences = split_sentences(params.text)
                if not sentences:
                    raise JobError("El texto no contiene nada que locutar.", retryable=False)
                base_seed = params.seed if params.seed is not None else random.randint(0, 2**31 - 1)
                total = params.variations * (len(sentences) + 1)
                done = 0
                variants: list[Variant] = []
                t_gen = time.perf_counter()
                audio_seconds = 0.0

                ref_wav: Optional[Path] = None
                if reference is not None:
                    ref_wav = work / "reference.wav"
                    try:
                        audio.load_reference(reference, ref_wav, self.ffmpeg)
                    except audio.AudioError as e:
                        raise JobError(f"Muestra de referencia no válida: {e}", retryable=False) from e

                style: Optional[audio.StyleReference] = None
                if style_ref is not None:
                    try:
                        style = audio.analyze_style_reference(style_ref, work / "style.wav", self.ffmpeg)
                    except audio.AudioError as e:
                        raise JobError(f"Audio de referencia no válido: {e}", retryable=False) from e
                target_lufs = params.targetLufs
                if style is not None and params.matchLoudness and style.lufs is not None:
                    target_lufs = max(-30.0, min(-9.0, style.lufs))
                tempo_factor: Optional[float] = None

                for v in range(params.variations):
                    seed = (base_seed + v) % (2**31)
                    chunks: list[np.ndarray] = []
                    for i, sentence in enumerate(sentences):
                        check()
                        req = SynthRequest(
                            text=sentence, language=params.language, speed=params.speed if provider.native_speed else 1.0,
                            voice=voice_name, reference_wav=ref_wav,
                            exaggeration=params.exaggeration if params.exaggeration is not None else defaults.get("exaggeration"),
                            cfg_weight=params.cfgWeight if params.cfgWeight is not None else defaults.get("cfgWeight"),
                            temperature=params.temperature, seed=seed + i,
                            instructions=params.stylePrompt if provider.supports_instructions else None,
                        )
                        wav = provider.synthesize(req, cancel)
                        check()
                        chunks.append(audio.trim_silence(audio.to_mono(wav), provider.sample_rate))
                        done += 1
                        progress(min(90, 5 + int(85 * done / total)), f"Versión {v + 1}/{params.variations} · frase {i + 1}/{len(sentences)}")
                    x = audio.concat_with_pauses(chunks, provider.sample_rate, params.sentencePauseMs)
                    if not provider.native_speed and abs(params.speed - 1.0) >= 0.01:
                        x = audio.change_speed(x, provider.sample_rate, params.speed, self.ffmpeg, work)
                    if style is not None and params.matchDuration:
                        current = len(x) / provider.sample_rate
                        tempo_factor = max(0.8, min(1.25, current / style.duration))  # >1 acelera, <1 frena; acotado para no deformar la voz
                        x = audio.change_speed(x, provider.sample_rate, tempo_factor, self.ffmpeg, work)
                    x = audio.resample(x, provider.sample_rate, self.s.output_sample_rate)
                    x, loud = audio.normalize(x, self.s.output_sample_rate, target_lufs)
                    stem = work / f"voz-{v + 1}-{uuid.uuid4().hex[:6]}"
                    wav_path, mp3_path = stem.with_suffix(".wav"), stem.with_suffix(".mp3")
                    audio.write_wav(wav_path, x, self.s.output_sample_rate, "PCM_24")
                    info = audio.validate_output(wav_path)
                    audio.encode_mp3(wav_path, mp3_path, self.s.output_mp3_bitrate, self.ffmpeg)
                    done += 1
                    audio_seconds += info["duration"]
                    variants.append(Variant(v, seed, wav_path, mp3_path, info["duration"], loud.lufs, loud.true_peak_db))
                    progress(min(92, 5 + int(85 * done / total)), f"Versión {v + 1} lista")

                gen_s = time.perf_counter() - t_gen
                g = gpu.gpu_info()
                metrics = {
                    "model": provider.name, "modelVersion": provider.version(), "device": g.name if g else "cpu",
                    "loadSeconds": round(load_s, 2), "genSeconds": round(gen_s, 2), "audioSeconds": round(audio_seconds, 2),
                    "rtf": round(gen_s / audio_seconds, 3) if audio_seconds else None,
                    "vramPeakMb": round(gpu.vram_peak_mb() or 0) or None,
                    "sampleRate": self.s.output_sample_rate, "bitDepth": 24, "variations": params.variations,
                }
                if style is not None:
                    metrics["styleRef"] = {
                        "durationSec": round(style.duration, 2), "lufs": round(style.lufs, 1) if style.lufs is not None else None,
                        "targetLufs": round(target_lufs, 1) if target_lufs is not None else None,
                        "tempoFactor": round(tempo_factor, 3) if tempo_factor is not None else None,
                    }
                self.manager.touch()
                return variants, metrics
        except ModelLoadError as e:
            raise JobError(str(e), retryable=e.retryable) from e
        except audio.AudioError as e:
            raise JobError(str(e), retryable=False) from e
        except (Cancelled, JobError):
            raise
        except Exception as e:  # CUDA OOM u otros fallos del modelo
            oom = "out of memory" in str(e).lower()
            if oom:
                self.manager.unload()
            raise JobError(f"{type(e).__name__}: {e}", retryable=True) from e

    # ------------------------------------------------------------------ trabajo del servidor
    def run(self, job: ClaimedJob, cancel: threading.Event, progress: Progress) -> dict:
        assert self.client is not None
        if job.kind != "tts":
            raise JobError(f"Tipo de trabajo no soportado: {job.kind}", retryable=False)
        work = self.s.ai_work_dir / f"job-{job.id}-{uuid.uuid4().hex[:6]}"
        work.mkdir(parents=True, exist_ok=True)
        try:
            reference: Optional[Path] = None
            if job.voice.referenceAssetId:
                cache = self.s.ai_work_dir / "ref-cache"
                cache.mkdir(parents=True, exist_ok=True)
                reference = cache / f"{job.voice.referenceSha256 or job.voice.referenceAssetId}.bin"
                if not reference.exists():
                    self.client.download_reference(job.voice.referenceAssetId, reference, job.voice.referenceSha256)
            style_ref: Optional[Path] = None
            if job.styleRef is not None:
                cache = self.s.ai_work_dir / "ref-cache"
                cache.mkdir(parents=True, exist_ok=True)
                style_ref = cache / f"style-{job.styleRef.sha256}.bin"
                if not style_ref.exists():
                    self.client.download_reference(job.styleRef.assetId, style_ref, job.styleRef.sha256)
            variants, metrics = self.produce(job.provider, job.params, job.voice.providerVoice, job.voice.defaults, reference, work, cancel, progress, style_ref)
            for i, v in enumerate(variants):
                if cancel.is_set():
                    raise Cancelled()
                progress(93 + i, f"Subiendo versión {v.index + 1}")
                self.client.upload(job.id, v.wav, v.index, "wav", v.seed, v.lufs, v.true_peak_db, v.seconds)
                self.client.upload(job.id, v.mp3, v.index, "mp3", v.seed, v.lufs, v.true_peak_db, v.seconds)
            return metrics
        finally:
            shutil.rmtree(work, ignore_errors=True)  # nunca se acumulan temporales
