"""Comprueba que PyTorch ve la GPU y que sus kernels incluyen la arquitectura real (RTX 50xx = sm_120)."""
import sys

try:
    import torch
except ImportError:
    print("PyTorch no está instalado."); sys.exit(2)

print("torch", torch.__version__, "| CUDA del build:", torch.version.cuda)
if not torch.cuda.is_available():
    print("CUDA no disponible: revisa el controlador NVIDIA y que torch sea el build cu128."); sys.exit(1)
name = torch.cuda.get_device_name(0)
cap = torch.cuda.get_device_capability(0)
arches = torch.cuda.get_arch_list()
need = f"sm_{cap[0]}{cap[1]}"
print("GPU:", name, "| capacidad:", cap, "| arquitecturas compiladas:", arches)
total = torch.cuda.get_device_properties(0).total_memory / 2**20
print(f"VRAM total: {total:.0f} MB")
if need not in arches and f"compute_{cap[0]}{cap[1]}" not in arches:
    print(f"FALLO: este build de PyTorch no incluye {need}. Instala torch desde el índice cu128 (o más nuevo)."); sys.exit(1)
x = torch.randn(1024, 1024, device="cuda"); y = (x @ x).sum().item()
print("Prueba de cálculo en GPU: OK")
