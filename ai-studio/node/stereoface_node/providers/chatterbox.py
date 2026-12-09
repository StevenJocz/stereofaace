from __future__ import annotations

import threading
from typing import Optional

import numpy as np

from .base import SynthRequest, TTSProvider

_LANG = {"es": "es", "en": "en"}


class ChatterboxProvider(TTSProvider):
    """Chatterbox Multilingual (Resemble AI, MIT). Voz expresiva con 23 idiomas y clonación zero-shot a partir de una
    muestra. `exaggeration` y `cfg_weight` controlan emoción y ritmo. Sus salidas llevan una marca de agua inaudible
    (PerTh) puesta por el propio modelo. No tiene control de velocidad nativo."""

    id = "chatterbox"
    name = "Chatterbox Multilingual"
    vram_mb = 4500
    native_speed = False
    sample_rate = 24000

    def __init__(self, allow_download: bool = True) -> None:
        self.allow_download = allow_download
        self._model = None

    def availability(self) -> tuple[bool, Optional[str]]:
        try:
            from chatterbox.mtl_tts import ChatterboxMultilingualTTS  # noqa: F401
        except ImportError:
            return False, "Paquete `chatterbox-tts` no instalado (ver scripts/install-windows.ps1 -WithChatterbox)"
        return True, None

    def load(self, device: str) -> None:
        from chatterbox.mtl_tts import ChatterboxMultilingualTTS

        self._model = ChatterboxMultilingualTTS.from_pretrained(device=device)
        self.sample_rate = int(getattr(self._model, "sr", 24000))

    def unload(self) -> None:
        self._model = None

    def version(self) -> str:
        try:
            import importlib.metadata as md

            return f"chatterbox-tts {md.version('chatterbox-tts')}"
        except Exception:
            return "chatterbox-tts"

    def synthesize(self, req: SynthRequest, cancel: threading.Event) -> np.ndarray:
        import torch

        if self._model is None:
            raise RuntimeError("Chatterbox no está cargado")
        if req.seed is not None:
            torch.manual_seed(req.seed)
            if torch.cuda.is_available():
                torch.cuda.manual_seed_all(req.seed)
        lang = _LANG.get(req.language.split("-")[0].lower(), "es")
        kwargs: dict = {"language_id": lang}
        if req.reference_wav is not None:
            kwargs["audio_prompt_path"] = str(req.reference_wav)
        if req.exaggeration is not None:
            kwargs["exaggeration"] = req.exaggeration
        if req.cfg_weight is not None:
            kwargs["cfg_weight"] = req.cfg_weight
        if req.temperature is not None:
            kwargs["temperature"] = req.temperature
        with torch.inference_mode():
            wav = self._model.generate(req.text, **kwargs)
        return wav.detach().cpu().numpy().reshape(-1).astype(np.float32)
