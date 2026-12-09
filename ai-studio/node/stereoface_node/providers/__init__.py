from __future__ import annotations

from typing import Callable

from ..config import Settings
from .base import SynthRequest, TTSProvider

__all__ = ["SynthRequest", "TTSProvider", "build_providers"]


def _factories(settings: Settings) -> dict[str, Callable[[], TTSProvider]]:
    # Las importaciones son perezosas: un modelo sin sus dependencias no impide arrancar el nodo.
    def kokoro() -> TTSProvider:
        from .kokoro import KokoroProvider

        return KokoroProvider(settings.allow_model_download)

    def chatterbox() -> TTSProvider:
        from .chatterbox import ChatterboxProvider

        return ChatterboxProvider(settings.allow_model_download)

    def voicebox() -> TTSProvider:
        from .voicebox import VoiceboxProvider

        return VoiceboxProvider(settings.voicebox_url, settings.voicebox_model, settings.voicebox_voice, settings.voicebox_timeout_sec)

    def mock() -> TTSProvider:
        from .mock import MockProvider

        return MockProvider()

    return {"kokoro": kokoro, "chatterbox": chatterbox, "voicebox": voicebox, "mock": mock}


def build_providers(settings: Settings) -> dict[str, TTSProvider]:
    """Registro de proveedores habilitados. Para añadir un modelo nuevo: crear su clase y una entrada en `_factories`."""
    f = _factories(settings)
    return {pid: f[pid]() for pid in settings.providers if pid in f}
