import threading

import pytest

from stereoface_node.models import ModelLoadError, ModelManager
from stereoface_node.providers.base import SynthRequest, TTSProvider


class Fake(TTSProvider):
    def __init__(self, pid, vram, ok=True, fail=None):
        self.id, self.name, self.vram_mb = pid, pid.title(), vram
        self.ok, self.fail, self.loads, self.unloads = ok, fail, 0, 0

    def availability(self):
        return (self.ok, None if self.ok else "sin pesos")

    def load(self, device):
        if self.fail:
            raise RuntimeError(self.fail)
        self.loads += 1

    def unload(self):
        self.unloads += 1

    def synthesize(self, req: SynthRequest, cancel: threading.Event):
        raise NotImplementedError


def mgr(providers, free=8000, idle=300, clock=None):
    state = {"free": free}
    m = ModelManager({p.id: p for p in providers}, "cuda", 768, idle, free_vram=lambda: state["free"], clock=clock or (lambda: 0.0))
    return m, state


def test_only_one_heavy_model_is_loaded_and_the_previous_is_unloaded_first():
    a, b = Fake("a", 3000), Fake("b", 4500)
    m, _ = mgr([a, b])
    m.acquire("a")
    m.acquire("b")
    assert (a.unloads, b.loads, m.loaded) == (1, 1, "b")


def test_reusing_the_loaded_model_does_not_reload_it():
    a = Fake("a", 3000)
    m, _ = mgr([a])
    m.acquire("a"); m.acquire("a")
    assert a.loads == 1


def test_refuses_to_load_when_vram_does_not_fit_and_says_why():
    a = Fake("a", 6000)
    m, _ = mgr([a], free=5000)
    with pytest.raises(ModelLoadError, match="VRAM insuficiente") as e:
        m.acquire("a")
    assert e.value.retryable and a.loads == 0 and m.loaded is None


def test_unavailable_or_unknown_providers_are_not_retryable():
    m, _ = mgr([Fake("a", 100, ok=False)])
    with pytest.raises(ModelLoadError, match="sin pesos") as e:
        m.acquire("a")
    assert not e.value.retryable
    with pytest.raises(ModelLoadError) as e2:
        m.acquire("zzz")
    assert not e2.value.retryable


def test_a_failed_load_leaves_nothing_loaded_and_oom_is_retryable():
    a = Fake("a", 100, fail="CUDA out of memory")
    m, _ = mgr([a])
    with pytest.raises(ModelLoadError) as e:
        m.acquire("a")
    assert e.value.retryable and m.loaded is None


def test_idle_unload_after_the_timeout_only():
    t = {"now": 0.0}
    a = Fake("a", 100)
    m, _ = mgr([a], idle=300, clock=lambda: t["now"])
    m.acquire("a")
    t["now"] = 299
    assert not m.unload_if_idle() and m.loaded == "a"
    t["now"] = 301
    assert m.unload_if_idle() and m.loaded is None


def test_idle_unload_never_blocks_or_unloads_while_a_job_holds_the_lock():
    a = Fake("a", 100)
    m, _ = mgr([a], idle=1, clock=lambda: 1000.0)
    m.acquire("a")
    done = threading.Event()

    def other():
        # Otro hilo (el de latidos) intenta descargar mientras el trabajo tiene el candado.
        assert m.unload_if_idle() is False
        done.set()

    with m.lock:
        t = threading.Thread(target=other)
        t.start()
        assert done.wait(2)
        t.join()
    assert m.loaded == "a"
