from __future__ import annotations

import io
import threading
import time
from typing import Optional

import httpx
import numpy as np
import soundfile as sf

from .. import audio
from ..contracts import Cancelled, JobError
from .base import SynthRequest, TTSProvider


class VoiceboxProvider(TTSProvider):
    """Cliente HTTP delgado hacia Voicebox (https://github.com/jamiepine/voicebox) que corre en ESTE mismo PC.

    Voicebox es quien carga los modelos y ocupa la VRAM (por eso `vram_mb = 0` aquí); el nodo solo le pide audio por su
    endpoint compatible con OpenAI `POST /v1/audio/speech` (devuelve el WAV en la misma respuesta). Voicebox no tiene
    autenticación y solo escucha en loopback, así que este proveedor se niega a hablar con otra dirección.

    Verificado en la documentación oficial (versión 0.7): puerto 17493, campos model/voice/input/response_format/speed/
    instructions y `GET /v1/audio/voices`. NO verificado contra la aplicación real: el valor exacto de `model` y de `voice`
    para cada motor. Por eso ambos son configurables y, si la voz no existe, el error lista las que Voicebox ofrece.
    """

    id = "voicebox"
    name = "Voicebox (Qwen3-TTS, Kokoro, TADA…)"
    vram_mb = 0
    native_speed = True
    supports_instructions = True
    sample_rate = 24000

    def __init__(self, base_url: str = "http://127.0.0.1:17493", model: str = "", default_voice: str = "",
                 timeout_sec: float = 300.0, transport: Optional[httpx.BaseTransport] = None) -> None:
        self.base_url = base_url.rstrip("/")
        self.model = model.strip()
        self.default_voice = default_voice.strip()
        self.timeout_sec = timeout_sec
        self._transport = transport
        self._avail: tuple[float, tuple[bool, Optional[str]]] = (0.0, (False, None))

    def _client(self, timeout: float) -> httpx.Client:
        return httpx.Client(base_url=self.base_url, timeout=timeout, transport=self._transport, follow_redirects=False)

    # ------------------------------------------------------------------ disponibilidad
    def availability(self) -> tuple[bool, Optional[str]]:
        now = time.monotonic()
        if now - self._avail[0] < 5:  # el latido lo consulta cada pocos segundos; no hace falta preguntar siempre
            return self._avail[1]
        try:
            with self._client(1.5) as c:
                res = c.get("/v1/audio/voices")
            result: tuple[bool, Optional[str]] = (True, None) if res.status_code == 200 else (False, f"Voicebox respondió {res.status_code} en /v1/audio/voices.")
        except httpx.HTTPError:
            result = (False, f"Voicebox no está abierto en este PC ({self.base_url}). Ábrelo para usarlo: solo escucha mientras su aplicación está abierta.")
        self._avail = (now, result)
        return result

    def load(self, device: str) -> None:  # Voicebox carga sus propios modelos al recibir la primera petición
        ok, reason = self.availability()
        if not ok:
            raise RuntimeError(reason or "Voicebox no disponible")

    def unload(self) -> None:  # no tenemos nada cargado: la VRAM es de Voicebox
        return None

    def version(self) -> str:
        return "voicebox-api"

    # ------------------------------------------------------------------ síntesis
    def _voices(self) -> list[str]:
        with self._client(10) as c:
            res = c.get("/v1/audio/voices")
        if res.status_code != 200:
            return []
        data = res.json()
        items = data.get("voices", data) if isinstance(data, dict) else data
        names: list[str] = []
        for it in items if isinstance(items, list) else []:
            if isinstance(it, str):
                names.append(it)
            elif isinstance(it, dict):
                for key in ("id", "name", "voice"):
                    if isinstance(it.get(key), str):
                        names.append(it[key])
        return names

    def synthesize(self, req: SynthRequest, cancel: threading.Event) -> np.ndarray:
        voice = req.voice if req.voice and req.voice != "default" else self.default_voice
        body: dict = {"input": req.text, "response_format": "wav", "speed": min(4.0, max(0.25, req.speed))}
        if voice:
            body["voice"] = voice
        if self.model:
            body["model"] = self.model
        if req.instructions:
            body["instructions"] = req.instructions

        result: dict = {}
        client = self._client(self.timeout_sec)

        def run() -> None:
            try:
                result["response"] = client.post("/v1/audio/speech", json=body)
            except Exception as e:  # incluye el cierre del cliente al cancelar
                result["error"] = e

        worker = threading.Thread(target=run, daemon=True)
        worker.start()
        while worker.is_alive():
            worker.join(0.2)
            if cancel.is_set():
                client.close()  # corta la conexión; Voicebox puede terminar lo que ya empezó, pero aquí no se espera
                raise Cancelled()
        client.close()
        if "error" in result:
            raise JobError(f"No se pudo hablar con Voicebox ({type(result['error']).__name__}). ¿Está abierto?", retryable=True)

        res: httpx.Response = result["response"]
        if res.status_code == 200:
            return self._decode(res.content)
        if res.status_code in (202, 409):
            raise JobError("Voicebox todavía no tiene descargado el modelo (lo está bajando o hay que descargarlo en su aplicación).", retryable=True)
        if res.status_code in (400, 404, 422):
            try:
                known = ", ".join(self._voices()[:12]) or "ninguna"
            except Exception:
                known = "no se pudo consultar"
            raise JobError(f"Voicebox rechazó la petición ({res.status_code}). Voces/perfiles que ofrece: {known}. Revisa la voz '{voice or '(ninguna)'}' o VOICEBOX_MODEL.", retryable=False)
        raise JobError(f"Voicebox respondió {res.status_code}.", retryable=res.status_code >= 500)

    def _decode(self, content: bytes) -> np.ndarray:
        try:
            x, sr = sf.read(io.BytesIO(content), dtype="float32")
        except Exception as e:
            raise JobError(f"Voicebox no devolvió un WAV válido ({type(e).__name__}).", retryable=True) from e
        x = audio.to_mono(x)
        if sr != self.sample_rate:
            x = audio.resample(x, int(sr), self.sample_rate)
        return x.astype(np.float32)
