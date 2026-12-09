"""Ejecutor + cliente + contrato, con el proveedor de pruebas y un servidor simulado (sin GPU)."""
import json
import threading
from pathlib import Path

import httpx
import numpy as np
import pytest
import soundfile as sf

from stereoface_node.client import AuthError, ServerClient, ServerUnreachable
from stereoface_node.config import Settings
from stereoface_node.contracts import Cancelled, ClaimedJob, JobError, TtsParams
from stereoface_node.executor import Executor
from stereoface_node.models import ModelManager
from stereoface_node.providers.mock import MockProvider

FIXTURE = Path(__file__).resolve().parents[2] / "contract" / "claimed-job.json"
SCRIPT = "Siente la frecuencia. Vive la música. ¡Esto es StereoFace Radio!"


def settings(tmp_path, **kw):
    return Settings(ai_work_dir=tmp_path / "work", ai_models_dir=tmp_path / "models", enable_mock=True, _env_file=None, **kw)


def executor(tmp_path, client=None, **kw):
    s = settings(tmp_path, **kw)
    m = ModelManager({"mock": MockProvider()}, device="cpu", idle_unload_sec=0)
    return Executor(s, m, client), s


def params(**kw):
    return TtsParams(text=SCRIPT, voiceId="v", **kw)


def test_the_shared_contract_fixture_parses_in_python():
    job = ClaimedJob.model_validate(json.loads(FIXTURE.read_text(encoding="utf-8")))
    assert job.params.variations == 2 and job.voice.providerVoice == "em_alex" and job.leaseSeconds == 90


def test_https_is_mandatory_except_for_localhost():
    with pytest.raises(ValueError, match="https"):
        Settings(stereoface_url="http://stereoface.online", _env_file=None)
    Settings(stereoface_url="http://localhost:3000", _env_file=None)
    Settings(stereoface_url="https://stereoface.online", _env_file=None)


def test_produces_professional_wav_and_mp3_per_variation(tmp_path):
    ex, s = executor(tmp_path)
    work = tmp_path / "w"; work.mkdir()
    steps = []
    variants, metrics = ex.produce("mock", params(variations=2, seed=7), "tone", {}, None, work, threading.Event(), lambda p, m: steps.append((p, m)))
    assert len(variants) == 2
    assert variants[0].seed == 7 and variants[1].seed == 8
    for v in variants:
        info = sf.info(v.wav)
        assert (info.samplerate, info.subtype, info.channels) == (48000, "PCM_24", 1)
        assert v.mp3.stat().st_size > 2000
        assert v.lufs == pytest.approx(-16.0, abs=0.6)
        assert v.true_peak_db <= -0.9
    assert metrics["sampleRate"] == 48000 and metrics["bitDepth"] == 24 and metrics["variations"] == 2 and metrics["rtf"] is not None
    pcts = [p for p, _ in steps]
    assert pcts == sorted(pcts) and pcts[-1] <= 92


def test_same_seed_and_params_reproduce_the_same_audio(tmp_path):
    ex, _ = executor(tmp_path)
    a = tmp_path / "a"; b = tmp_path / "b"; a.mkdir(); b.mkdir()
    va, _ = ex.produce("mock", params(seed=123), "tone", {}, None, a, threading.Event(), lambda *_: None)
    vb, _ = ex.produce("mock", params(seed=123), "tone", {}, None, b, threading.Event(), lambda *_: None)
    xa, _ = sf.read(va[0].wav); xb, _ = sf.read(vb[0].wav)
    assert np.allclose(xa, xb)


def test_cancelling_stops_before_producing_files(tmp_path):
    ex, _ = executor(tmp_path)
    work = tmp_path / "w"; work.mkdir()
    cancel = threading.Event()
    cancel.set()
    with pytest.raises(Cancelled):
        ex.produce("mock", params(), "tone", {}, None, work, cancel, lambda *_: None)
    assert not list(work.glob("*.wav"))


def test_cancel_in_the_middle_of_synthesis(tmp_path):
    ex, _ = executor(tmp_path)
    work = tmp_path / "w"; work.mkdir()
    cancel = threading.Event()

    def progress(pct, msg):
        if "frase 1/" in msg:
            cancel.set()

    with pytest.raises(Cancelled):
        ex.produce("mock", params(), "tone", {}, None, work, cancel, progress)


def test_unknown_provider_is_a_non_retryable_failure(tmp_path):
    ex, _ = executor(tmp_path)
    with pytest.raises(JobError) as e:
        ex.produce("fantasma", params(), "x", {}, None, tmp_path, threading.Event(), lambda *_: None)
    assert e.value.retryable is False


# ------------------------------------------------------------------ cliente HTTP contra un servidor simulado
def fake_server(calls, claim_body=None, status=200):
    def handler(request: httpx.Request) -> httpx.Response:
        calls.append((request.method, request.url.path, dict(request.url.params), request.headers.get("authorization")))
        p = request.url.path
        if status != 200:
            return httpx.Response(status, json={"error": "x"})
        if p.endswith("/claim"):
            return httpx.Response(200, json={"job": claim_body}) if claim_body else httpx.Response(204)
        if p.endswith("/heartbeat"):
            return httpx.Response(200, json={"ok": True, "cancel": ["abc"]})
        if p.endswith("/progress"):
            return httpx.Response(200, json={"cancel": False})
        if p.endswith("/assets"):
            return httpx.Response(201, json={"id": "asset-1"})
        return httpx.Response(200, json={"ok": True})

    return handler


def client(handler):
    return ServerClient("https://stereoface.online", "sfn_tok", transport=httpx.MockTransport(handler))


def test_client_sends_the_bearer_token_and_parses_claims():
    calls = []
    job = json.loads(FIXTURE.read_text(encoding="utf-8"))
    c = client(fake_server(calls, job))
    got = c.claim(["kokoro"], None)
    assert got and got.id == job["id"]
    assert calls[0][1] == "/api/ai-studio/node/claim" and calls[0][3] == "Bearer sfn_tok"
    assert client(fake_server([], None)).claim(["kokoro"], None) is None


def test_client_maps_auth_and_outages_to_distinct_errors():
    with pytest.raises(AuthError):
        client(fake_server([], status=401)).claim(["kokoro"], None)
    with pytest.raises(ServerUnreachable):
        client(fake_server([], status=503)).heartbeat({})

    def boom(_):
        raise httpx.ConnectError("sin red")

    with pytest.raises(ServerUnreachable):
        client(boom).heartbeat({})


def test_full_run_uploads_wav_and_mp3_for_each_variant_and_cleans_up(tmp_path):
    calls = []
    c = client(fake_server(calls))
    ex, s = executor(tmp_path, c)
    job = ClaimedJob.model_validate({**json.loads(FIXTURE.read_text(encoding="utf-8")), "provider": "mock"})
    metrics = ex.run(job, threading.Event(), lambda *_: None)
    puts = [x for x in calls if x[0] == "PUT"]
    assert len(puts) == 4  # 2 variantes × (wav + mp3)
    assert {(x[2]["variant"], x[2]["format"]) for x in puts} == {("0", "wav"), ("0", "mp3"), ("1", "wav"), ("1", "mp3")}
    assert metrics["variations"] == 2
    assert not [d for d in (s.ai_work_dir).glob("job-*")]  # sin temporales


def test_work_dir_is_cleaned_even_when_the_job_fails(tmp_path):
    ex, s = executor(tmp_path, client(fake_server([])))
    job = ClaimedJob.model_validate({**json.loads(FIXTURE.read_text(encoding="utf-8")), "provider": "inexistente"})
    with pytest.raises(JobError):
        ex.run(job, threading.Event(), lambda *_: None)
    assert not list(s.ai_work_dir.glob("job-*"))


# ------------------------------------------------------------------ audio de referencia de estilo
def _reference_wav(path, seconds=6.0, amp=0.05, sr=24000):
    t = np.arange(int(seconds * sr)) / sr
    sf.write(path, (np.sin(2 * np.pi * 220 * t) * amp).astype("float32"), sr)
    return path


def _ffmpeg_or_skip():
    from stereoface_node import audio
    try:
        return audio.find_ffmpeg("")
    except audio.AudioError:
        pytest.skip("FFmpeg no está instalado")


def test_matching_the_style_reference_loudness_and_duration(tmp_path):
    _ffmpeg_or_skip()
    ref = _reference_wav(tmp_path / "jingle.wav", seconds=6.0, amp=0.05)
    ex, _ = executor(tmp_path)
    work = tmp_path / "w"
    work.mkdir()
    p = params(targetLufs=-16, matchLoudness=True, matchDuration=True)
    variants, metrics = ex.produce("mock", p, "x", {}, None, work, threading.Event(), lambda *_: None, style_ref=ref)
    info = metrics["styleRef"]
    assert info["tempoFactor"] is not None and 0.8 <= info["tempoFactor"] <= 1.25
    assert info["targetLufs"] == pytest.approx(info["lufs"], abs=0.1)
    assert variants[0].lufs == pytest.approx(info["targetLufs"], abs=1.0)  # el nivel sigue al jingle, no al -16 por defecto


def test_loudness_is_not_copied_when_the_option_is_off(tmp_path):
    _ffmpeg_or_skip()
    ref = _reference_wav(tmp_path / "jingle.wav", amp=0.5)
    ex, _ = executor(tmp_path)
    work = tmp_path / "w"
    work.mkdir()
    variants, metrics = ex.produce("mock", params(targetLufs=-16, matchLoudness=False), "x", {}, None, work, threading.Event(), lambda *_: None, style_ref=ref)
    assert metrics["styleRef"]["tempoFactor"] is None
    assert variants[0].lufs == pytest.approx(-16, abs=1.0)


def test_a_silent_style_reference_is_a_permanent_failure(tmp_path):
    _ffmpeg_or_skip()
    ref = _reference_wav(tmp_path / "silencio.wav", amp=0.0)
    ex, _ = executor(tmp_path)
    work = tmp_path / "w"
    work.mkdir()
    with pytest.raises(JobError) as e:
        ex.produce("mock", params(), "x", {}, None, work, threading.Event(), lambda *_: None, style_ref=ref)
    assert e.value.retryable is False
