from __future__ import annotations

import threading
import zlib
from typing import Optional

import numpy as np

from .base import SynthRequest, TTSProvider


class MockProvider(TTSProvider):
    """Sintetizador de pruebas: produce un tono modulado, NO voz humana. Permite probar la cola, el nodo y la
    subida de archivos sin GPU. Es determinista por texto y semilla. Solo se activa con ENABLE_MOCK=1."""

    id = "mock"
    name = "Sintetizador de pruebas"
    vram_mb = 0
    native_speed = True
    sample_rate = 24000

    def __init__(self) -> None:
        self.loaded = False

    def availability(self) -> tuple[bool, Optional[str]]:
        return True, None

    def load(self, device: str) -> None:
        self.loaded = True

    def unload(self) -> None:
        self.loaded = False

    def synthesize(self, req: SynthRequest, cancel: threading.Event) -> np.ndarray:
        seed = req.seed if req.seed is not None else zlib.crc32(req.text.encode())
        rng = np.random.default_rng(seed)
        base = 110 + float(rng.uniform(0, 40))
        seconds = max(0.6, len(req.text) * 0.055 / max(req.speed, 0.1))
        t = np.arange(int(seconds * self.sample_rate)) / self.sample_rate
        syllable = 0.5 + 0.5 * np.sin(2 * np.pi * 4.2 * t)
        x = np.sin(2 * np.pi * base * t) * 0.35 + np.sin(2 * np.pi * base * 2.01 * t) * 0.15
        x = (x * syllable).astype(np.float32)
        for _ in range(4):  # simula trabajo y permite cancelar a mitad de síntesis
            if cancel.is_set():
                break
        return x
