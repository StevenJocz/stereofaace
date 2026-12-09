# Instalación del nodo (PC con GPU, Windows 11)

Hardware objetivo: Ryzen 7 8700F · RTX 5060 Ti 8 GB (Blackwell, `sm_120`) · 16 GB RAM · SSD NVMe. Todo se hace en `ai-studio/node/`.

## 1. Requisitos (una vez)

| Qué | Cómo |
|---|---|
| Controlador NVIDIA ≥ 570 | nvidia.com/drivers (`nvidia-smi` debe mostrar la GPU y «CUDA Version» ≥ 12.8). El **toolkit CUDA completo no hace falta**: los wheels de PyTorch traen su runtime. |
| Python **3.12** (no 3.13: algunas dependencias de audio aún no publican wheels) | python.org o `winget install Python.Python.3.12` |
| espeak-ng (fonética en español para Kokoro) | `winget install eSpeak-NG.eSpeak-NG` y reabrir PowerShell |
| FFmpeg | `winget install Gyan.FFmpeg`. Si no, el nodo usa el de `imageio-ffmpeg` (ya está en `requirements.txt`). |
| Git | para clonar el repo |

Cierra juegos, navegadores con aceleración y Ollama mientras generes: la VRAM es de 8 GB y el nodo **se niega a cargar un modelo si no queda libre** (VRAM del modelo + 768 MB de margen).

## 2. Instalar

```powershell
git clone https://github.com/StevenJocz/stereofaace.git
cd stereofaace
git checkout feature/ai-studio
cd ai-studio\node
.\scripts\install-windows.ps1 -WithChatterbox
```

El script: crea `.venv`, instala **PyTorch desde `https://download.pytorch.org/whl/cu128`**, las dependencias, Kokoro y (con `-WithChatterbox`) `chatterbox-tts --no-deps` + sus dependencias, y ejecuta `scripts/check_gpu.py`.

**Criterio de éxito de este paso:** `check_gpu.py` imprime `Prueba de cálculo en GPU: OK` y `sm_120` aparece en las arquitecturas. Si falla con «no incluye sm_120»: instala un build de PyTorch más nuevo (cu128 o superior; si el estable aún no lo trae, el nightly `--pre --index-url https://download.pytorch.org/whl/nightly/cu128`). Si `pip` de Chatterbox rompe torch, reinstala torch cu128 y repite `pip install --no-deps chatterbox-tts`.

## 3. Configurar

```powershell
copy .env.example .env
notepad .env
```

- `STEREOFACE_URL`: `https://stereoface.online` (o `http://localhost:3000` para probar contra tu entorno local). HTTP solo se acepta para localhost.
- `STEREOFACE_NODE_TOKEN`: se crea en el panel → **AI Studio → Nodo de IA → Crear token** (se muestra una vez; si lo pierdes, revoca y crea otro).
- Los pesos se descargan solos la primera vez (Hugging Face, ~1–3 GB por modelo) en la caché de HF; para fijar carpeta: `setx HF_HOME D:\ai-models\hf`. Ponlos **fuera del repo** (están ignorados por Git de todos modos).

## 4. Comprobar y arrancar

```powershell
.\.venv\Scripts\python -m stereoface_node check          # GPU, FFmpeg y proveedores (● disponible / ○ motivo)
.\.venv\Scripts\python -m stereoface_node serve          # conecta con el servidor y procesa trabajos
```

En el panel, `AI Studio → Resumen` debe mostrar **Nodo conectado**, tu GPU y los proveedores disponibles. Diagnóstico local: `http://127.0.0.1:8765/health` (solo bucle local).

Para arrancar con Windows: crea una tarea programada «Al iniciar sesión» que ejecute `.\.venv\Scripts\python -m stereoface_node serve` en `ai-studio\node` (o usa NSSM). El nodo se reconecta solo tras cortes de red y respeta los reintentos del servidor.

## 5. Probar sin servidor (aceptación del audio)

```powershell
.\.venv\Scripts\python -m stereoface_node synth --provider kokoro --voice em_alex `
  --text "Siente la frecuencia. Vive la música. ¡Esto es StereoFace Radio!" --variations 3 --out .\out --name prueba
# Con Chatterbox y una muestra AUTORIZADA:
.\.venv\Scripts\python -m stereoface_node synth --provider chatterbox --reference .\muestra.wav `
  --exaggeration 0.5 --text "..." --out .\out --name chatterbox
```

Genera `out\*.wav` (48 kHz, 24 bits, −16 LUFS) y `out\*-metrics.json` con tiempo de carga, tiempo de generación, RTF, VRAM pico y GPU. **Escúchalos**: la calidad artística se juzga con el oído.

## Solución de problemas

| Síntoma | Causa probable |
|---|---|
| `sm_120 is not compatible` / CUDA no disponible | PyTorch sin kernels Blackwell → reinstalar cu128+ |
| «VRAM insuficiente para …» | Otra app usa la GPU (`nvidia-smi`) |
| Kokoro: «Falta espeak-ng» | Instalar espeak-ng y reabrir la terminal |
| Chatterbox: «no instalado» | Ejecutar el script con `-WithChatterbox` |
| `Token de nodo no válido` | Token revocado o mal copiado; crear otro |
| El panel dice «desconectado» con el nodo en marcha | Reloj del PC desfasado, proxy/antivirus bloqueando HTTPS saliente, o URL errónea (`/health` local muestra `lastError`) |
