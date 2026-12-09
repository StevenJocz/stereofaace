from __future__ import annotations

import threading
from typing import Optional

import numpy as np

from .base import SynthRequest, TTSProvider


class KokoroProvider(TTSProvider):
    """Kokoro-82M (Apache 2.0). Muy rápido y ligero (~1 GB de VRAM). Voces fijas, sin clonación ni control de emoción.
    El español usa `espeak-ng` para la fonética: debe estar instalado en el sistema."""

    id = "kokoro"
    name = "Kokoro 82M"
    vram_mb = 1200
    native_speed = True
    sample_rate = 24000

    def __init__(self, allow_download: bool = True) -> None:
        self.allow_download = allow_download
        self._pipe = None
        self._lang = None

    def availability(self) -> tuple[bool, Optional[str]]:
        try:
            import kokoro  # noqa: F401
        except ImportError:
            return False, "Paquete `kokoro` no instalado"
        import shutil

        if not shutil.which("espeak-ng") and not _espeak_via_python():
            return False, "Falta espeak-ng (necesario para el español)"
        return True, None

    def load(self, device: str) -> None:
        from kokoro import KPipeline

        self._device = device
        self._pipe = KPipeline(lang_code="e", device=device)  # "e" = español
        self._lang = "e"

    def unload(self) -> None:
        self._pipe = None

    def version(self) -> str:
        try:
            import importlib.metadata as md

            return f"kokoro {md.version('kokoro')}"
        except Exception:
            return "kokoro"

    def synthesize(self, req: SynthRequest, cancel: threading.Event) -> np.ndarray:
        if self._pipe is None:
            raise RuntimeError("Kokoro no está cargado")
        parts: list[np.ndarray] = []
        for _gs, _ps, audio in self._pipe(req.text, voice=req.voice or "em_alex", speed=req.speed):
            if cancel.is_set():
                break
            a = audio.detach().cpu().numpy() if hasattr(audio, "detach") else np.asarray(audio)
            parts.append(a.astype(np.float32))
        if not parts:
            raise RuntimeError("Kokoro no produjo audio")
        return np.concatenate(parts)


def _espeak_via_python() -> bool:
    try:
        import espeakng_loader  # noqa: F401  (viene con `misaki`/`kokoro` y trae su propia copia)

        return True
    except Exception:
        return False
