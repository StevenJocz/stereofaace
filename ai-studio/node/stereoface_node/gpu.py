from __future__ import annotations

import shutil
import subprocess
from dataclasses import dataclass
from typing import Optional

import psutil


@dataclass
class GpuInfo:
    name: str
    vram_total_mb: float
    vram_free_mb: float
    temp_c: Optional[float] = None
    util_pct: Optional[float] = None

    def as_contract(self) -> dict:
        d = {"name": self.name, "vramTotalMb": round(self.vram_total_mb), "vramFreeMb": round(self.vram_free_mb)}
        if self.temp_c is not None:
            d["tempC"] = self.temp_c
        if self.util_pct is not None:
            d["utilPct"] = self.util_pct
        return d


def _nvidia_smi() -> Optional[GpuInfo]:
    exe = shutil.which("nvidia-smi")
    if not exe:
        return None
    try:
        out = subprocess.run(
            [exe, "--query-gpu=name,memory.total,memory.free,temperature.gpu,utilization.gpu", "--format=csv,noheader,nounits"],
            capture_output=True, text=True, timeout=5, check=True,
        ).stdout.strip().splitlines()[0]
        name, total, free, temp, util = [x.strip() for x in out.split(",")]
        return GpuInfo(name, float(total), float(free), float(temp) if temp.replace(".", "").isdigit() else None,
                       float(util) if util.replace(".", "").isdigit() else None)
    except Exception:
        return None


def gpu_info() -> Optional[GpuInfo]:
    """Estado real de la GPU. Primero PyTorch (lo que de verdad usarán los modelos), si no, nvidia-smi."""
    try:
        import torch

        if torch.cuda.is_available():
            free, total = torch.cuda.mem_get_info(0)
            smi = _nvidia_smi()
            return GpuInfo(torch.cuda.get_device_name(0), total / 2**20, free / 2**20,
                           smi.temp_c if smi else None, smi.util_pct if smi else None)
    except Exception:
        pass
    return _nvidia_smi()


def cuda_report() -> dict:
    """Diagnóstico para `/health`: ¿esta build de PyTorch puede ejecutar en esta GPU (sm_120 en Blackwell)?"""
    try:
        import torch
    except ImportError:
        return {"torch": None, "cuda": False, "reason": "PyTorch no instalado"}
    info: dict = {"torch": torch.__version__, "cudaBuild": torch.version.cuda, "cuda": torch.cuda.is_available()}
    if torch.cuda.is_available():
        cap = torch.cuda.get_device_capability(0)
        arches = torch.cuda.get_arch_list()
        need = f"sm_{cap[0]}{cap[1]}"
        info.update(capability=f"{cap[0]}.{cap[1]}", archList=arches, archSupported=need in arches or f"compute_{cap[0]}{cap[1]}" in arches)
        if not info["archSupported"]:
            info["reason"] = f"Este PyTorch no incluye {need}; instala el build cu128 o superior."
    else:
        info["reason"] = "CUDA no disponible"
    return info


def vram_peak_mb() -> Optional[float]:
    try:
        import torch

        if torch.cuda.is_available():
            return torch.cuda.max_memory_allocated(0) / 2**20
    except Exception:
        pass
    return None


def reset_vram_peak() -> None:
    try:
        import torch

        if torch.cuda.is_available():
            torch.cuda.reset_peak_memory_stats(0)
    except Exception:
        pass


def system_stats(work_dir) -> dict:
    vm = psutil.virtual_memory()
    try:
        disk = shutil.disk_usage(work_dir).free / 2**30
    except Exception:
        disk = None
    stats = {"cpuPct": psutil.cpu_percent(interval=None), "ramTotalMb": round(vm.total / 2**20), "ramFreeMb": round(vm.available / 2**20)}
    if disk is not None:
        stats["diskFreeGb"] = round(disk, 1)
    return stats
