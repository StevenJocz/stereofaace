"""Procesamiento de audio del nodo: solo NumPy/SciPy/pyloudnorm y FFmpeg con argumentos fijos (nunca un shell)."""
from __future__ import annotations

import math
import os
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import Optional, Sequence

import numpy as np
import pyloudnorm as pyln
import soundfile as sf
from scipy.signal import resample_poly


class AudioError(Exception):
    pass


def find_ffmpeg(configured: str = "") -> str:
    """FFmpeg configurado, el del sistema, o el que trae `imageio-ffmpeg` (cómodo en Windows)."""
    if configured and Path(configured).is_file():
        return configured
    found = shutil.which("ffmpeg")
    if found:
        return found
    try:
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception as e:  # pragma: no cover - depende del entorno
        raise AudioError("No se encontró FFmpeg (instálalo o `pip install imageio-ffmpeg`).") from e


def run_ffmpeg(args: Sequence[str], ffmpeg: str, timeout: int = 120) -> None:
    cmd = [ffmpeg, "-nostdin", "-hide_banner", "-loglevel", "error", "-y", *args]
    try:
        subprocess.run(cmd, check=True, capture_output=True, timeout=timeout)  # lista de argumentos: sin shell
    except subprocess.CalledProcessError as e:
        raise AudioError(f"FFmpeg falló: {e.stderr.decode('utf-8', 'replace')[-300:]}") from e
    except subprocess.TimeoutExpired as e:
        raise AudioError("FFmpeg tardó demasiado.") from e


def to_mono(x: np.ndarray) -> np.ndarray:
    x = np.asarray(x, dtype=np.float32)
    return x.mean(axis=1) if x.ndim == 2 else x


def resample(x: np.ndarray, sr_in: int, sr_out: int) -> np.ndarray:
    if sr_in == sr_out:
        return x.astype(np.float32, copy=False)
    g = math.gcd(sr_in, sr_out)
    return resample_poly(x, sr_out // g, sr_in // g).astype(np.float32)


def trim_silence(x: np.ndarray, sr: int, threshold_db: float = -50.0, keep_ms: int = 80) -> np.ndarray:
    """Quita el silencio sobrante al inicio y al final conservando un respiro natural."""
    thr = 10 ** (threshold_db / 20)
    idx = np.flatnonzero(np.abs(x) > thr)
    if idx.size == 0:
        return x
    keep = int(sr * keep_ms / 1000)
    return x[max(0, idx[0] - keep) : min(len(x), idx[-1] + keep)]


def fade(x: np.ndarray, sr: int, in_ms: int = 8, out_ms: int = 25) -> np.ndarray:
    x = x.copy()
    n_in, n_out = min(len(x), int(sr * in_ms / 1000)), min(len(x), int(sr * out_ms / 1000))
    if n_in:
        x[:n_in] *= np.linspace(0, 1, n_in, dtype=np.float32)
    if n_out:
        x[-n_out:] *= np.linspace(1, 0, n_out, dtype=np.float32)
    return x


def concat_with_pauses(chunks: Sequence[np.ndarray], sr: int, pause_ms: int) -> np.ndarray:
    if not chunks:
        raise AudioError("No hay audio que unir.")
    gap = np.zeros(int(sr * pause_ms / 1000), dtype=np.float32)
    parts: list[np.ndarray] = []
    for i, c in enumerate(chunks):
        if i:
            parts.append(gap)
        parts.append(fade(c, sr))
    return np.concatenate(parts)


def change_speed(x: np.ndarray, sr: int, speed: float, ffmpeg: str, work: Path) -> np.ndarray:
    """Cambia la velocidad sin cambiar el tono (FFmpeg atempo) para modelos sin control nativo."""
    if abs(speed - 1.0) < 0.01:
        return x
    src, dst = work / "speed_in.wav", work / "speed_out.wav"
    sf.write(src, x, sr, subtype="FLOAT")
    run_ffmpeg(["-i", str(src), "-filter:a", f"atempo={speed:.4f}", str(dst)], ffmpeg)
    y, _ = sf.read(dst, dtype="float32")
    return to_mono(y)


@dataclass
class Loudness:
    lufs: Optional[float]
    true_peak_db: float


def true_peak_db(x: np.ndarray, sr: int) -> float:
    """Pico real (dBTP) con sobremuestreo ×4, como pide ITU-R BS.1770."""
    if len(x) == 0:
        return -120.0
    up = resample_poly(x, 4, 1)
    p = float(np.max(np.abs(up)))
    return 20 * math.log10(p) if p > 0 else -120.0


def measure(x: np.ndarray, sr: int) -> Loudness:
    lufs: Optional[float] = None
    if len(x) >= int(sr * 0.4):  # BS.1770 necesita al menos un bloque de 400 ms
        v = pyln.Meter(sr).integrated_loudness(x.astype(np.float64))
        lufs = None if (math.isinf(v) or math.isnan(v)) else float(v)
    return Loudness(lufs, true_peak_db(x, sr))


def normalize(x: np.ndarray, sr: int, target_lufs: Optional[float], ceiling_db: float = -1.0) -> tuple[np.ndarray, Loudness]:
    """Lleva la locución al nivel objetivo sin pasar del techo de true peak (reduce ganancia en lugar de recortar)."""
    m = measure(x, sr)
    if target_lufs is None or m.lufs is None:
        peak = m.true_peak_db
        if peak > ceiling_db:
            x = x * (10 ** ((ceiling_db - peak) / 20))
        return x.astype(np.float32), measure(x, sr)
    gain_db = target_lufs - m.lufs
    y = x * (10 ** (gain_db / 20))
    peak = true_peak_db(y, sr)
    if peak > ceiling_db:
        y = y * (10 ** ((ceiling_db - peak) / 20))
    y = y.astype(np.float32)
    return y, measure(y, sr)


def write_wav(path: Path, x: np.ndarray, sr: int, subtype: str = "PCM_24") -> None:
    sf.write(path, np.clip(x, -1.0, 1.0), sr, subtype=subtype, format="WAV")


def encode_mp3(wav: Path, mp3: Path, bitrate: str, ffmpeg: str) -> None:
    if not bitrate.endswith("k") or not bitrate[:-1].isdigit():
        raise AudioError("Tasa de MP3 no válida.")
    run_ffmpeg(["-i", str(wav), "-codec:a", "libmp3lame", "-b:a", bitrate, "-id3v2_version", "3", str(mp3)], ffmpeg)


def load_reference(src: Path, dst: Path, ffmpeg: str, max_seconds: int = 40, sr: int = 24000) -> float:
    """Convierte una muestra subida (mp3/m4a/ogg/wav…) a WAV mono limpio y de duración acotada. Devuelve la duración."""
    run_ffmpeg(["-i", str(src), "-t", str(max_seconds), "-ac", "1", "-ar", str(sr), "-vn", str(dst)], ffmpeg)
    y, rate = sf.read(dst, dtype="float32")
    seconds = len(y) / rate
    if seconds < 3:
        raise AudioError(f"La muestra dura {seconds:.1f} s; se necesitan al menos 3 s (ideal 6–30 s).")
    if float(np.sqrt(np.mean(np.square(y)))) < 10 ** (-55 / 20):
        raise AudioError("La muestra está casi en silencio.")
    return seconds


@dataclass
class StyleReference:
    duration: float
    lufs: Optional[float]


def analyze_style_reference(src: Path, dst: Path, ffmpeg: str, max_seconds: int = 300) -> StyleReference:
    """Mide un audio de ejemplo (jingle): duración y nivel LUFS. No extrae su voz ni su música."""
    run_ffmpeg(["-i", str(src), "-t", str(max_seconds), "-ac", "1", "-ar", "24000", "-vn", str(dst)], ffmpeg)
    y, rate = sf.read(dst, dtype="float32")
    y = to_mono(y)
    seconds = len(y) / rate
    if seconds < 1:
        raise AudioError(f"El audio de referencia dura {seconds:.1f} s; se necesita al menos 1 s.")
    m = measure(y, rate)
    if m.lufs is None:
        raise AudioError("El audio de referencia está en silencio o es demasiado corto para medir su nivel.")
    return StyleReference(seconds, m.lufs)


def validate_output(path: Path, expect_min_seconds: float = 0.3) -> dict:
    """Comprobación técnica del archivo final antes de subirlo."""
    info = sf.info(path)
    y, _ = sf.read(path, dtype="float32")
    if not np.all(np.isfinite(y)):
        raise AudioError("El audio contiene valores no válidos (NaN).")
    if info.duration < expect_min_seconds:
        raise AudioError(f"El audio es demasiado corto ({info.duration:.2f} s).")
    rms = float(np.sqrt(np.mean(np.square(y)))) if y.size else 0.0
    if rms < 10 ** (-60 / 20):
        raise AudioError("El audio resultó silencioso.")
    if float(np.max(np.abs(y))) > 1.0:
        raise AudioError("El audio recorta (supera 0 dBFS).")
    return {"duration": info.duration, "sampleRate": info.samplerate, "channels": info.channels, "subtype": info.subtype}


def cleanup(*paths: Path) -> None:
    for p in paths:
        try:
            if p.is_dir():
                shutil.rmtree(p, ignore_errors=True)
            elif p.exists():
                os.remove(p)
        except OSError:
            pass
