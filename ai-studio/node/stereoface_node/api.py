from __future__ import annotations

import io
import threading
from contextlib import asynccontextmanager
from pathlib import Path

import soundfile as sf
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field

from . import __version__, gpu
from .contracts import Cancelled, JobError, TtsParams
from .worker import Worker

LOCAL_HOSTS = {"localhost", "127.0.0.1", "[::1]", "::1"}


class LocalTts(BaseModel):
    provider: str = "kokoro"
    voice: str = "em_alex"
    text: str = Field(min_length=1, max_length=1500)
    speed: float = Field(default=1.0, ge=0.6, le=1.5)
    exaggeration: float | None = None
    seed: int | None = None


def create_app(worker: Worker) -> FastAPI:
    @asynccontextmanager
    async def lifespan(_: FastAPI):
        worker.start()
        yield
        worker.shutdown()

    app = FastAPI(title="StereoFace AI Node", version=__version__, lifespan=lifespan, docs_url=None, redoc_url=None)

    @app.middleware("http")
    async def only_local(request: Request, call_next):
        # Protege contra DNS rebinding: solo se atiende con Host de bucle local.
        host = (request.headers.get("host") or "").rsplit(":", 1)[0] if not (request.headers.get("host") or "").startswith("[") else "[::1]"
        if host not in LOCAL_HOSTS:
            return JSONResponse({"error": "Solo acceso local."}, status_code=403)
        return await call_next(request)

    @app.get("/health")
    def health():
        g = gpu.gpu_info()
        return {
            "ok": True, "version": __version__, "serverConnected": worker.server_ok, "authFailed": worker.auth_failed,
            "lastError": worker.last_error or None, "activeJobId": worker.active_job, "loadedProvider": worker.manager.loaded,
            "gpu": g.as_contract() if g else None, "cuda": gpu.cuda_report(),
            "providers": {pid: {"available": ok, "reason": why} for pid, (ok, why) in worker.availability().items()},
        }

    @app.post("/v1/tts")
    def local_tts(body: LocalTts):
        """Diagnóstico local: sintetiza sin pasar por el servidor (útil para medir tiempos y VRAM)."""
        import tempfile

        if worker.active_job:
            raise HTTPException(409, "El nodo está ocupado con un trabajo.")
        params = TtsParams(text=body.text, voiceId="local", speed=body.speed, exaggeration=body.exaggeration, seed=body.seed)
        with tempfile.TemporaryDirectory(dir=worker.s.ai_work_dir) as tmp:
            try:
                variants, metrics = worker.executor.produce(body.provider, params, body.voice, {}, None, Path(tmp), threading.Event(), lambda *_: None)
            except JobError as e:
                raise HTTPException(422, str(e))
            except Cancelled:
                raise HTTPException(499, "Cancelado")
            data, sr = sf.read(variants[0].wav, dtype="float32")
            buf = io.BytesIO()
            sf.write(buf, data, sr, subtype="PCM_24", format="WAV")
            return Response(buf.getvalue(), media_type="audio/wav", headers={"x-metrics": __import__("json").dumps(metrics)})

    return app
