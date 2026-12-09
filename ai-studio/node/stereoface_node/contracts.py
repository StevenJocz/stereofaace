"""Espejo en Python de `src/modules/aistudio/contracts.ts`. Si cambia uno, cambia el otro (hay una prueba de contrato)."""
from __future__ import annotations

from typing import Optional

from pydantic import BaseModel, Field


class TtsParams(BaseModel):
    text: str = Field(min_length=1, max_length=1500)
    voiceId: str
    language: str = "es-CO"
    speed: float = Field(default=1.0, ge=0.6, le=1.5)
    exaggeration: Optional[float] = Field(default=None, ge=0, le=1.5)
    cfgWeight: Optional[float] = Field(default=None, ge=0, le=1)
    temperature: Optional[float] = Field(default=None, ge=0.1, le=1.5)
    seed: Optional[int] = Field(default=None, ge=0, le=2**31 - 1)
    variations: int = Field(default=1, ge=1, le=4)
    sentencePauseMs: int = Field(default=250, ge=0, le=1500)
    targetLufs: Optional[float] = Field(default=-16.0, ge=-30, le=-9)
    stylePrompt: Optional[str] = Field(default=None, max_length=500)  # solo informativo: ningún modelo actual lo recibe
    styleRefAssetId: Optional[str] = None
    matchLoudness: bool = True
    matchDuration: bool = False


class JobVoice(BaseModel):
    id: str
    provider: str
    providerVoice: str = ""
    referenceAssetId: Optional[str] = None
    referenceSha256: Optional[str] = None
    defaults: dict[str, float] = Field(default_factory=dict)


class StyleRef(BaseModel):
    assetId: str
    sha256: str


class ClaimedJob(BaseModel):
    id: str
    kind: str
    provider: str
    attempt: int
    params: TtsParams
    voice: JobVoice
    styleRef: Optional[StyleRef] = None
    leaseSeconds: int


class Cancelled(Exception):
    """El administrador canceló el trabajo (o el servidor ya no lo reconoce): se detiene sin reintentar."""


class JobError(Exception):
    """Fallo de un trabajo. `retryable` decide si el servidor lo vuelve a poner en cola."""

    def __init__(self, message: str, retryable: bool = True):
        super().__init__(message)
        self.retryable = retryable
