from __future__ import annotations

import gc
import logging
import threading
import time
from typing import Callable, Optional

from .gpu import gpu_info
from .providers.base import TTSProvider

log = logging.getLogger("stereoface.models")


class ModelLoadError(Exception):
    def __init__(self, message: str, retryable: bool = True):
        super().__init__(message)
        self.retryable = retryable


class ModelManager:
    """Una sola GPU de 8 GB: solo hay UN modelo pesado cargado a la vez. Pedir otro descarga el anterior primero,
    comprueba que quepa en la VRAM libre y no carga si no cabe. Descarga solo tras un rato de inactividad."""

    def __init__(
        self,
        providers: dict[str, TTSProvider],
        device: str = "cuda",
        vram_margin_mb: int = 768,
        idle_unload_sec: int = 300,
        free_vram: Callable[[], Optional[float]] | None = None,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.providers = providers
        self.device = device
        self.margin = vram_margin_mb
        self.idle = idle_unload_sec
        self._free_vram = free_vram or self._default_free
        self._clock = clock
        self.loaded: Optional[str] = None
        self._last_used = 0.0
        self.lock = threading.RLock()

    @staticmethod
    def _default_free() -> Optional[float]:
        g = gpu_info()
        return g.vram_free_mb if g else None

    def _empty_cache(self) -> None:
        gc.collect()
        try:
            import torch

            if torch.cuda.is_available():
                torch.cuda.empty_cache()
        except Exception:
            pass

    def unload(self) -> None:
        with self.lock:
            if self.loaded:
                log.info("Descargando %s", self.loaded)
                self.providers[self.loaded].unload()
                self.loaded = None
                self._empty_cache()

    def acquire(self, provider_id: str) -> TTSProvider:
        """Devuelve el proveedor cargado y listo. Mantén `self.lock` mientras lo uses (un trabajo a la vez)."""
        with self.lock:
            p = self.providers.get(provider_id)
            if p is None:
                raise ModelLoadError(f"El nodo no tiene el proveedor «{provider_id}» habilitado.", retryable=False)
            ok, reason = p.availability()
            if not ok:
                raise ModelLoadError(f"{p.name} no está disponible: {reason}", retryable=False)
            if self.loaded == provider_id:
                self._last_used = self._clock()
                return p
            self.unload()
            if self.device == "cuda" and p.vram_mb:
                free = self._free_vram()
                if free is not None and free < p.vram_mb + self.margin:
                    raise ModelLoadError(
                        f"VRAM insuficiente para {p.name}: libres {free:.0f} MB, hacen falta ~{p.vram_mb + self.margin} MB. "
                        "Cierra otras aplicaciones que usen la GPU (juegos, Ollama, navegadores con aceleración)."
                    )
            started = self._clock()
            try:
                p.load(self.device)
            except Exception as e:
                self.loaded = None
                self._empty_cache()
                oom = "out of memory" in str(e).lower()
                raise ModelLoadError(f"No se pudo cargar {p.name}: {e}", retryable=oom) from e
            self.loaded = provider_id
            self._last_used = self._clock()
            log.info("%s cargado en %.1f s", p.name, self._clock() - started)
            return p

    def touch(self) -> None:
        self._last_used = self._clock()

    def unload_if_idle(self) -> bool:
        # Sin bloquear: si hay un trabajo en curso el candado está ocupado y simplemente no se descarga.
        if not self.lock.acquire(blocking=False):
            return False
        try:
            if self.loaded and self.idle > 0 and self._clock() - self._last_used >= self.idle:
                self.unload()
                return True
            return False
        finally:
            self.lock.release()
