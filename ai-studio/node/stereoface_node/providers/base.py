from __future__ import annotations

import threading
from abc import ABC, abstractmethod
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

import numpy as np


@dataclass
class SynthRequest:
    text: str
    language: str  # es-CO, es-MX, en-US…
    speed: float = 1.0
    voice: str = ""  # identificador de la voz dentro del proveedor
    reference_wav: Optional[Path] = None  # muestra de referencia ya convertida
    exaggeration: Optional[float] = None
    cfg_weight: Optional[float] = None
    temperature: Optional[float] = None
    seed: Optional[int] = None
    #: Descripción en lenguaje natural de cómo debe sonar la voz (solo la usan los motores que la aceptan).
    instructions: Optional[str] = None


class TTSProvider(ABC):
    """Contrato que debe cumplir un modelo de voz. Añadir un modelo = una clase nueva y registrarla; nada más cambia."""

    id: str = ""
    name: str = ""
    kind: str = "tts"
    #: VRAM aproximada que ocupa cargado (MB). Se usa para decidir si cabe antes de cargarlo.
    vram_mb: int = 0
    #: `True` si el modelo cambia la velocidad por sí mismo; si no, el ejecutor la aplica con FFmpeg.
    native_speed: bool = False
    #: `True` si el motor acepta instrucciones de estilo en texto (prompt de voz).
    supports_instructions: bool = False
    sample_rate: int = 24000

    @abstractmethod
    def availability(self) -> tuple[bool, Optional[str]]:
        """¿Se puede usar? Comprobación barata (sin cargar pesos): dependencias, pesos locales, GPU."""

    @abstractmethod
    def load(self, device: str) -> None: ...

    @abstractmethod
    def unload(self) -> None: ...

    @abstractmethod
    def synthesize(self, req: SynthRequest, cancel: threading.Event) -> np.ndarray:
        """Devuelve audio mono float32 a `self.sample_rate`. Debe revisar `cancel` entre pasos largos."""

    def version(self) -> str:
        return ""
