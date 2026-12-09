<#
 Instala el nodo de IA en Windows 11 con una NVIDIA RTX serie 50 (Blackwell, sm_120).
 Uso (PowerShell, desde ai-studio/node):   .\scripts\install-windows.ps1 [-WithChatterbox]
 Requisitos previos: Python 3.12 (python.org), controlador NVIDIA reciente (>= 570), espeak-ng (para Kokoro en español).
#>
param([switch]$WithChatterbox)
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")

if (-not (Get-Command python -ErrorAction SilentlyContinue)) { throw "Instala Python 3.12 desde python.org y vuelve a abrir PowerShell." }
python -m venv .venv
$py = ".\.venv\Scripts\python.exe"
& $py -m pip install --upgrade pip

# 1) PyTorch con CUDA 12.8 (incluye kernels sm_120). Si pytorch.org publica un cu13x estable, cambia el índice.
& $py -m pip install torch torchaudio --index-url https://download.pytorch.org/whl/cu128

# 2) Dependencias base y del nodo
& $py -m pip install -r requirements.txt
& $py -m pip install -e ".[dev]"

# 3) Modelos
& $py -m pip install -r requirements-gpu.txt
if ($WithChatterbox) { & $py -m pip install --no-deps chatterbox-tts; & $py -m pip install conformer diffusers omegaconf resemble-perth s3tokenizer pykakasi "pyloudnorm" }

# 4) Verificación honesta: si sm_120 no aparece, PyTorch NO podrá usar la GPU.
& $py scripts/check_gpu.py
if (-not (Test-Path .env)) { Copy-Item .env.example .env; Write-Host "Se creó .env: pon STEREOFACE_NODE_TOKEN." }
