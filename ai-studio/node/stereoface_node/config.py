from __future__ import annotations

from pathlib import Path
from urllib.parse import urlparse

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Configuración del nodo. Todo viene del entorno o de `.env` (nunca de Git)."""

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    stereoface_url: str = ""
    stereoface_node_token: str = ""
    # Solo para desarrollo contra http://localhost; en producción se exige HTTPS.
    allow_insecure: bool = False

    ai_models_dir: Path = Path("./models")
    ai_work_dir: Path = Path("./work")

    enabled_providers: str = "kokoro,chatterbox"
    enable_mock: bool = False
    allow_model_download: bool = True
    idle_unload_sec: int = 300
    vram_margin_mb: int = 768

    output_sample_rate: int = 48000
    output_mp3_bitrate: str = "192k"
    ffmpeg_path: str = ""

    poll_interval_sec: float = 3.0
    heartbeat_sec: float = 10.0
    http_timeout_sec: float = 60.0

    # Voicebox (opcional: añadir "voicebox" a ENABLED_PROVIDERS). Sin autenticación: solo loopback.
    voicebox_url: str = "http://127.0.0.1:17493"
    voicebox_model: str = ""
    voicebox_voice: str = ""
    voicebox_timeout_sec: float = 300.0

    local_host: str = "127.0.0.1"
    local_port: int = 8765

    @field_validator("stereoface_url")
    @classmethod
    def _strip_url(cls, v: str) -> str:
        return v.strip().rstrip("/")

    @field_validator("voicebox_url")
    @classmethod
    def _voicebox_is_loopback(cls, v: str) -> str:
        v = v.strip().rstrip("/")
        if urlparse(v).hostname not in ("localhost", "127.0.0.1", "::1"):
            raise ValueError("VOICEBOX_URL debe ser de este mismo PC (127.0.0.1): Voicebox no tiene autenticación.")
        return v

    @model_validator(mode="after")
    def _check_transport(self) -> "Settings":
        if self.stereoface_url:
            u = urlparse(self.stereoface_url)
            local = u.hostname in ("localhost", "127.0.0.1", "::1")
            if u.scheme != "https" and not (local or self.allow_insecure):
                raise ValueError("STEREOFACE_URL debe usar https (http solo para localhost).")
        return self

    @property
    def providers(self) -> list[str]:
        ids = [p.strip() for p in self.enabled_providers.split(",") if p.strip()]
        if self.enable_mock and "mock" not in ids:
            ids.append("mock")
        return ids


def load_settings() -> Settings:
    return Settings()
