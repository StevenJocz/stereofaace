from __future__ import annotations

import logging
import threading
import time
from typing import Optional

from . import __version__, gpu
from .client import AuthError, ServerClient, ServerRejected, ServerUnreachable
from .config import Settings
from .contracts import Cancelled, ClaimedJob, JobError
from .executor import Executor
from .models import ModelManager
from .providers.base import TTSProvider

log = logging.getLogger("stereoface.worker")


class Worker:
    """Dos hilos: uno ejecuta trabajos (de a uno) y otro envía latidos con telemetría aunque la GPU esté ocupada."""

    def __init__(self, settings: Settings, client: ServerClient, manager: ModelManager, executor: Executor,
                 providers: dict[str, TTSProvider]):
        self.s, self.client, self.manager, self.executor, self.providers = settings, client, manager, executor, providers
        self.stop = threading.Event()
        self.active_job: Optional[str] = None
        self.cancel_events: dict[str, threading.Event] = {}
        self.server_ok: Optional[bool] = None
        self.auth_failed = False
        self.last_error = ""
        self._avail: dict[str, tuple[bool, Optional[str]]] = {}
        self._avail_at = 0.0
        self._threads: list[threading.Thread] = []

    # ------------------------------------------------------------------ telemetría
    def availability(self) -> dict[str, tuple[bool, Optional[str]]]:
        if time.monotonic() - self._avail_at > 60 or not self._avail:
            self._avail = {pid: p.availability() for pid, p in self.providers.items()}
            self._avail_at = time.monotonic()
        return self._avail

    def status(self) -> dict:
        g = gpu.gpu_info()
        st = {
            "version": __version__,
            "platform": __import__("platform").platform(),
            "gpu": g.as_contract() if g else None,
            "loadedProvider": self.manager.loaded,
            "activeJobId": self.active_job,
            "providers": [
                {"id": pid, "kind": "tts", "available": ok, **({"reason": why[:300]} if why else {}), "vramMb": self.providers[pid].vram_mb}
                for pid, (ok, why) in self.availability().items()
            ],
            **gpu.system_stats(self.s.ai_work_dir),
        }
        return st

    # ------------------------------------------------------------------ hilos
    def start(self) -> None:
        self.s.ai_work_dir.mkdir(parents=True, exist_ok=True)
        for target, name in ((self._poll_loop, "poll"), (self._heartbeat_loop, "heartbeat")):
            t = threading.Thread(target=target, name=f"sf-{name}", daemon=True)
            t.start()
            self._threads.append(t)

    def shutdown(self) -> None:
        self.stop.set()
        for ev in self.cancel_events.values():
            ev.set()
        for t in self._threads:
            t.join(timeout=10)

    def _heartbeat_loop(self) -> None:
        while not self.stop.is_set():
            try:
                for job_id in self.client.heartbeat(self.status()):
                    ev = self.cancel_events.get(job_id)
                    if ev:
                        ev.set()
                self.server_ok, self.auth_failed, self.last_error = True, False, ""
            except AuthError as e:
                self.server_ok, self.auth_failed, self.last_error = False, True, str(e)
            except (ServerUnreachable, ServerRejected) as e:
                self.server_ok, self.last_error = False, str(e)
            except Exception as e:  # el latido nunca debe morir
                self.last_error = f"{type(e).__name__}: {e}"
            self.manager.unload_if_idle() if self.active_job is None else None
            self.stop.wait(self.s.heartbeat_sec)

    def _poll_loop(self) -> None:
        backoff = self.s.poll_interval_sec
        while not self.stop.is_set():
            try:
                usable = [pid for pid, (ok, _) in self.availability().items() if ok]
                job = self.client.claim(usable, self.manager.loaded) if usable and not self.auth_failed else None
                backoff = self.s.poll_interval_sec
            except AuthError:
                self.auth_failed = True
                self.stop.wait(30)
                continue
            except (ServerUnreachable, ServerRejected) as e:
                self.server_ok, self.last_error = False, str(e)
                backoff = min(backoff * 2, 60)  # sin servidor: los trabajos esperan allí; aquí solo se reintenta con calma
                self.stop.wait(backoff)
                continue
            if job is None:
                self.stop.wait(self.s.poll_interval_sec)
                continue
            self._execute(job)

    def _execute(self, job: ClaimedJob) -> None:
        cancel = threading.Event()
        self.cancel_events[job.id] = cancel
        self.active_job = job.id
        log.info("Trabajo %s (%s, intento %d)", job.id, job.provider, job.attempt)

        def progress(pct: int, msg: str) -> None:
            try:
                if self.client.progress(job.id, pct, msg):
                    cancel.set()
            except (ServerUnreachable, ServerRejected):
                pass  # un fallo de red momentáneo no debe tumbar la síntesis; el arrendamiento da margen

        try:
            metrics = self.executor.run(job, cancel, progress)
            self.client.complete(job.id, metrics)
            log.info("Trabajo %s completado (RTF %s)", job.id, metrics.get("rtf"))
        except Cancelled:
            self._report(job, "Cancelado por el administrador", retryable=False, cancelled=True)
        except JobError as e:
            log.warning("Trabajo %s falló: %s", job.id, e)
            self._report(job, str(e), e.retryable)
        except (ServerUnreachable, AuthError) as e:
            log.warning("Se perdió la conexión al terminar %s: %s (el servidor lo reintentará)", job.id, e)
        except Exception as e:
            log.exception("Error inesperado en %s", job.id)
            self._report(job, f"{type(e).__name__}: {e}", True)
        finally:
            self.cancel_events.pop(job.id, None)
            self.active_job = None

    def _report(self, job: ClaimedJob, message: str, retryable: bool, cancelled: bool = False) -> None:
        try:
            self.client.fail(job.id, message, retryable, cancelled)
        except Exception as e:
            log.warning("No se pudo informar el fallo de %s: %s", job.id, e)
