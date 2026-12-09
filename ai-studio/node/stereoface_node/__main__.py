from __future__ import annotations

import argparse
import json
import logging
import sys
import threading
import time
from pathlib import Path

from . import __version__
from .config import load_settings
from .contracts import TtsParams


def _build(settings, with_client: bool):
    from .client import ServerClient
    from .executor import Executor
    from .models import ModelManager
    from .providers import build_providers
    from .worker import Worker

    providers = build_providers(settings)
    device = "cpu"
    try:
        import torch

        device = "cuda" if torch.cuda.is_available() else "cpu"
    except ImportError:
        pass
    manager = ModelManager(providers, device=device, vram_margin_mb=settings.vram_margin_mb, idle_unload_sec=settings.idle_unload_sec)
    client = ServerClient(settings.stereoface_url, settings.stereoface_node_token, settings.http_timeout_sec) if with_client else None
    executor = Executor(settings, manager, client)
    return providers, manager, client, executor, Worker


def cmd_serve(settings) -> int:
    import uvicorn

    from .api import create_app

    if not settings.stereoface_url or not settings.stereoface_node_token:
        print("Falta STEREOFACE_URL o STEREOFACE_NODE_TOKEN en .env (el token se crea en /admin/ai-studio/nodo).", file=sys.stderr)
        return 2
    providers, manager, client, executor, Worker = _build(settings, True)
    worker = Worker(settings, client, manager, executor, providers)
    uvicorn.run(create_app(worker), host=settings.local_host, port=settings.local_port, log_level="info")
    return 0


def cmd_check(settings) -> int:
    from . import gpu
    from .providers import build_providers

    print(f"stereoface-node {__version__}")
    print(json.dumps(gpu.cuda_report(), indent=2, ensure_ascii=False))
    g = gpu.gpu_info()
    print("GPU:", g.as_contract() if g else "no detectada")
    try:
        from .audio import find_ffmpeg

        print("FFmpeg:", find_ffmpeg(settings.ffmpeg_path))
    except Exception as e:
        print("FFmpeg: NO ENCONTRADO", e)
    for pid, p in build_providers(settings).items():
        ok, why = p.availability()
        print(f"  {'●' if ok else '○'} {pid}: {'disponible' if ok else why}")
    return 0


def cmd_synth(settings, args) -> int:
    """Genera una locución sin servidor y registra tiempos y VRAM: la prueba de aceptación del nodo."""
    _providers, _manager, _client, executor, _ = _build(settings, False)
    params = TtsParams(text=args.text, voiceId="local", language=args.language, speed=args.speed, exaggeration=args.exaggeration,
                       seed=args.seed, variations=args.variations)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    work = settings.ai_work_dir / f"cli-{int(time.time())}"
    work.mkdir(parents=True, exist_ok=True)
    ref = Path(args.reference) if args.reference else None
    variants, metrics = executor.produce(args.provider, params, args.voice, {}, ref, work, threading.Event(),
                                         lambda p, m: print(f"  [{p:3d}%] {m}"))
    for v in variants:
        for src in (v.wav, v.mp3):
            dst = out / f"{args.name}-v{v.index + 1}{src.suffix}"
            dst.write_bytes(src.read_bytes())
        print(f"v{v.index + 1}: {v.seconds:.2f} s · {v.lufs and round(v.lufs, 1)} LUFS · pico {v.true_peak_db:.1f} dBTP · semilla {v.seed}")
    print(json.dumps(metrics, indent=2, ensure_ascii=False))
    (out / f"{args.name}-metrics.json").write_text(json.dumps(metrics, indent=2, ensure_ascii=False), encoding="utf-8")
    return 0


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    ap = argparse.ArgumentParser(prog="stereoface-node")
    sub = ap.add_subparsers(dest="cmd")
    sub.add_parser("serve", help="Conecta con StereoFace y procesa trabajos (por defecto)")
    sub.add_parser("check", help="Muestra GPU, FFmpeg y proveedores disponibles")
    s = sub.add_parser("synth", help="Genera una locución local (sin servidor) y mide tiempo y VRAM")
    s.add_argument("--text", required=True)
    s.add_argument("--provider", default="kokoro")
    s.add_argument("--voice", default="em_alex")
    s.add_argument("--language", default="es-CO")
    s.add_argument("--speed", type=float, default=1.0)
    s.add_argument("--exaggeration", type=float, default=None)
    s.add_argument("--seed", type=int, default=None)
    s.add_argument("--variations", type=int, default=1)
    s.add_argument("--reference", default=None, help="Muestra de referencia (solo con permiso del propietario de la voz)")
    s.add_argument("--out", default="./out")
    s.add_argument("--name", default="locucion")
    args = ap.parse_args(argv)
    settings = load_settings()
    if args.cmd == "check":
        return cmd_check(settings)
    if args.cmd == "synth":
        return cmd_synth(settings, args)
    return cmd_serve(settings)


if __name__ == "__main__":
    raise SystemExit(main())
