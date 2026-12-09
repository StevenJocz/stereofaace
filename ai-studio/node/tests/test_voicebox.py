"""Proveedor Voicebox contra un servidor SIMULADO (httpx.MockTransport). Verifica nuestro cliente, no la aplicación real."""
import io
import json
import threading

import httpx
import numpy as np
import pytest
import soundfile as sf

from stereoface_node.config import Settings
from stereoface_node.contracts import Cancelled, JobError
from stereoface_node.providers import build_providers
from stereoface_node.providers.base import SynthRequest
from stereoface_node.providers.voicebox import VoiceboxProvider


def wav_bytes(seconds=1.0, sr=44100):
    t = np.arange(int(seconds * sr)) / sr
    buf = io.BytesIO()
    sf.write(buf, (np.sin(2 * np.pi * 200 * t) * 0.3).astype("float32"), sr, format="WAV")
    return buf.getvalue()


def provider(handler, **kw):
    return VoiceboxProvider(transport=httpx.MockTransport(handler), **kw)


def test_sends_an_openai_style_request_with_instructions_and_resamples():
    seen = {}

    def handler(request: httpx.Request):
        seen["path"], seen["body"] = request.url.path, json.loads(request.content)
        return httpx.Response(200, content=wav_bytes(1.0, 44100))

    p = provider(handler, model="qwen", default_voice="locutor")
    x = p.synthesize(SynthRequest(text="Hola", language="es-CO", speed=1.1, voice="default", instructions="voz grave y cálida"), threading.Event())
    assert seen["path"] == "/v1/audio/speech"
    assert seen["body"] == {"input": "Hola", "response_format": "wav", "speed": 1.1, "voice": "locutor", "model": "qwen", "instructions": "voz grave y cálida"}
    assert x.dtype == np.float32 and len(x) == pytest.approx(24000, abs=50)  # 1 s a 24 kHz


def test_unavailable_when_voicebox_is_closed_and_cached_briefly():
    calls = []

    def handler(request):
        calls.append(1)
        raise httpx.ConnectError("cerrado")

    p = provider(handler)
    ok, reason = p.availability()
    assert not ok and "no está abierto" in reason
    p.availability()
    assert len(calls) == 1  # segunda consulta servida desde la caché


def test_available_when_voices_endpoint_answers():
    p = provider(lambda r: httpx.Response(200, json={"voices": [{"id": "a"}]}))
    assert p.availability() == (True, None)


@pytest.mark.parametrize("status,retryable", [(202, True), (409, True), (500, True), (404, False), (422, False)])
def test_error_statuses_map_to_retryable_or_permanent(status, retryable):
    def handler(request):
        if request.url.path == "/v1/audio/voices":
            return httpx.Response(200, json=["perfil-1", "perfil-2"])
        return httpx.Response(status, json={})

    with pytest.raises(JobError) as e:
        provider(handler).synthesize(SynthRequest(text="x", language="es-CO", voice="no-existe"), threading.Event())
    assert e.value.retryable is retryable
    if status in (404, 422):
        assert "perfil-1" in str(e.value)  # el error orienta con las voces que sí existen


def test_connection_failure_is_retryable_and_invalid_audio_too():
    def boom(request):
        raise httpx.ConnectError("x")

    with pytest.raises(JobError) as e:
        provider(boom).synthesize(SynthRequest(text="x", language="es-CO"), threading.Event())
    assert e.value.retryable
    with pytest.raises(JobError):
        provider(lambda r: httpx.Response(200, content=b"no es wav")).synthesize(SynthRequest(text="x", language="es-CO"), threading.Event())


def test_cancel_aborts_while_waiting():
    release = threading.Event()

    def slow(request):
        release.wait(5)
        return httpx.Response(200, content=wav_bytes())

    cancel = threading.Event()
    threading.Timer(0.3, cancel.set).start()
    with pytest.raises(Cancelled):
        provider(slow).synthesize(SynthRequest(text="x", language="es-CO"), cancel)
    release.set()


def test_voicebox_url_must_be_loopback_and_provider_is_opt_in(tmp_path):
    with pytest.raises(ValueError):
        Settings(voicebox_url="http://192.168.1.50:17493", _env_file=None)
    s = Settings(_env_file=None)
    assert "voicebox" not in build_providers(s)
