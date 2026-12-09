# Modelos evaluados

Fecha de la investigación: 2026-12-09. **Hecha por búsqueda web, no por ejecución:** en la máquina donde se desarrolló no hay GPU NVIDIA, así que calidad de audio, español colombiano, VRAM real y tiempos **no se midieron**. Hay que medirlos en tu PC (ver `pruebas.md`). Las licencias deben releerse en el repositorio de cada modelo antes de uso comercial; esto no es asesoría legal.

## Voz (Fase 1)

| Modelo | Licencia (código / pesos) | Español | VRAM aprox. | Clonación | Decisión |
|---|---|---|---|---|---|
| **Chatterbox Multilingual** (Resemble AI) | MIT / MIT ([HF](https://huggingface.co/ResembleAI/chatterbox)) | Sí, 23 idiomas; existen variantes ajustadas a español latino | ~3,5 GB solo TTS según NVIDIA | Sí, zero-shot con muestra; `exaggeration`/`cfg_weight` | **Principal.** Expresiva y con licencia comercial. Pone marca de agua inaudible (PerTh). Sin velocidad nativa (se aplica `atempo` con FFmpeg). Sus dependencias fijan versiones antiguas de PyTorch → se instala con `--no-deps` sobre torch cu128. |
| **Kokoro 82M** | Apache 2.0 / Apache 2.0 | Sí: `em_alex`, `em_santa` (M), `ef_dora` (F); fonética por espeak-ng (castellano/neutro) | ~1 GB | No | **Secundaria:** rapidísima, vista previa y respaldo. Sin acento colombiano ni emoción. |
| F5-TTS | MIT / **CC-BY-NC-4.0** (entrenado con Emilia) | Sí (checkpoints comunitarios) | ~4 GB | Sí | **Descartada**: pesos no comerciales. |
| XTTS-v2 (Coqui) | MPL / **CPML no comercial**; Coqui cerró en 2024 | Sí | ~4–5 GB | Sí | **Descartada**: no comercial y sin licencia disponible. |
| Fish Speech / OpenAudio S1-mini | Apache / **CC-BY-NC-SA-4.0** | Sí | ~4 GB | Sí | **Descartada** salvo licencia de pago de Fish Audio. |

**Acento colombiano:** ningún modelo abierto garantiza «colombiano» por un selector. Con Chatterbox el acento sigue a la **muestra de referencia**: para la voz de StereoFace Radio hace falta una grabación limpia (6–30 s, sin música) de un locutor colombiano *que autorice* su uso. La app la registra con consentimiento (Voces → «Nueva voz desde una muestra»). Sin muestra, el resultado será una voz genérica en español.

## Música, efectos, stems (Fases 2–5, sin implementar)

| Modelo | Licencia | Veredicto provisional |
|---|---|---|
| **ACE-Step 1.5** | MIT; la tarjeta indica uso comercial permitido ([arXiv](https://arxiv.org/abs/2602.00744)) | **Candidato música.** Nivel 6–8 GB: modelo 2B turbo + LM 0,6B; las variantes XL (4B) piden ≥12 GB → no caben. Verificar con prueba real en la RTX 5060 Ti. |
| MusicGen | MIT código / **CC-BY-NC-4.0 pesos** | **Descartado** (no comercial). |
| **Stable Audio Open 1.0** | Stability AI Community License: uso comercial gratis bajo 1 M USD/año de ingresos ([licencia](https://stability.ai/license)) | **Candidato efectos** (≤47 s, estéreo 44,1 kHz, ~1,2 B parámetros). Leer la licencia vigente; pesos con acceso restringido en Hugging Face (hay que aceptar términos). |
| AudioLDM2 | pesos reportados CC-BY-NC-SA 4.0 (**sin verificar en la tarjeta oficial**) | **Descartado** por precaución. |
| **Demucs (htdemucs)** | código MIT; el repo original está archivado (ene-2025), fork mantenido `adefossez/demucs`; **la licencia de los pesos es discutida** ([HF](https://huggingface.co/adefossez/HTDemucs/discussions/1)) | Candidato stems; **revisar licencia de pesos antes de uso comercial.** BS-RoFormer: licencia varía por checkpoint → evaluar en Fase 5. |

## DSP y utilidades

| Herramienta | Licencia | Uso |
|---|---|---|
| @breezystack/lamejs | **LGPL-3.0** (npm; fork de lamejs) | MP3 en el navegador (Editor/Jingle). Va empaquetado en el JS del panel: si algún día se distribuye el panel fuera de la organización, revisar las obligaciones de la LGPL (poder sustituir la librería) |
| FFmpeg | LGPL/GPL según build | MP3, `atempo`, conversión de muestras |
| pyloudnorm | MIT | LUFS (BS.1770) |
| SciPy / NumPy / soundfile | BSD | remuestreo, true peak, WAV 24 bits |
| Pedalboard (Spotify) | **GPL-3.0** (de memoria, sin reverificar) | Masterización (Fase 2). Es uso interno sin redistribuir el nodo, pero conviene saberlo. |
| DeepFilterNet | MIT/Apache-2.0 (de memoria, sin reverificar) | Limpieza de muestras (Fase 3) |
| Ollama + modelo Qwen/Llama de 4–8 B | según modelo | Planificador del AI Producer (Fase 6); **no cabe junto a un TTS en 8 GB** → ejecución secuencial |

## PyTorch y Blackwell (RTX 5060 Ti = `sm_120`)

Hacen falta builds de PyTorch con **CUDA 12.8 o superior** (índice `cu128`); los anteriores no traen kernels `sm_120` y la GPU «no funciona». La búsqueda mostró reportes de usuarios con nightly cu128; no pude confirmar desde aquí qué estable lo incluye. **Verifícalo siempre** con `python scripts/check_gpu.py`, que falla si `sm_120` no está en `torch.cuda.get_arch_list()`. Controlador NVIDIA ≥ 570.

## Fuentes consultadas

- [Chatterbox – Hugging Face](https://huggingface.co/ResembleAI/chatterbox) · [NVIDIA model card](https://build.nvidia.com/resembleai/chatterbox-multilingual-tts/modelcard)
- [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M)
- [ACE-Step 1.5 (arXiv)](https://arxiv.org/abs/2602.00744)
- [F5-TTS pesos CC-BY-NC](https://huggingface.co/SWivid/F5-TTS) · [XTTS licencia CPML](https://huggingface.co/coqui/XTTS-v1/raw/main/LICENSE) · [Fish S1-mini](https://huggingface.co/fishaudio/s1-mini)
- [Stable Audio Open](https://huggingface.co/stabilityai/stable-audio-open-1.0) · [Stability license](https://stability.ai/license)
- [MusicGen model card](https://facebookresearch.github.io/audiocraft/model_cards/MUSICGEN_MODEL_CARD.html)
- [Demucs](https://github.com/facebookresearch/demucs)
- [PyTorch sm_120 (foro)](https://discuss.pytorch.org/t/pytorch-support-for-sm120/216099)

## Voicebox (jamiepine/voicebox) como motor alternativo — proveedor escrito, sin probar en vivo

[Voicebox](https://github.com/jamiepine/voicebox) es un estudio de voz **local y de código abierto** con API REST y servidor MCP; agrupa varios motores y gestiona perfiles de voz. **No sustituye a AI Studio** (cola, aprobación, consentimiento, envío a AzuraCast y auditoría siguen en StereoFace): es un proveedor más del nodo, `voicebox`, un cliente HTTP delgado hacia su API local (`ai-studio/node/stereoface_node/providers/voicebox.py`). Opcional: se activa añadiendo `voicebox` a `ENABLED_PROVIDERS`.

**Verificado en su documentación oficial (versión 0.7, dic-2026):**
- API en `http://127.0.0.1:17493`, solo loopback y **sin autenticación** (por eso el nodo se niega a hablar con otra dirección). Escucha solo mientras su aplicación de escritorio está abierta.
- `POST /v1/audio/speech` (compatible con OpenAI): `model`, `voice`, `input` (≤ 10 000), `response_format` (wav…), `speed` (0.25–4), **`instructions`** → devuelve el audio en la misma respuesta. `GET /v1/audio/voices` lista perfiles y voces. Usamos `instructions` para el prompt «cómo quiero la voz» (el único motor donde ese prompt sí es una instrucción real).
- Windows: instalador MSI; en NVIDIA descarga su binario CUDA desde la aplicación.
- Español confirmado en: Qwen3-TTS (10 idiomas), TADA 3B y Kokoro. **No confirmado** en Chatterbox Multilingual (23 idiomas sin lista), CustomVoice, VoiceDesign ni OmniVoice. Su propia ficha avisa que Resemble considera Chatterbox «retirado».
- Licencias: código MIT, pero **los binarios distribuidos incluyen componentes GPL-3.0** (se usa como proceso aparte por HTTP, sin enlazarlo). Pesos: Qwen3-TTS, Kokoro y LuxTTS Apache-2.0; Chatterbox MIT; **TADA: Llama 3.2** (uso comercial con sus condiciones); **OmniVoice: CC-BY-NC → no usar** en la radio.

**Sin verificar (probar en el PC con GPU):**
- Valores exactos de `model` y `voice` por motor (por eso son configurables: `VOICEBOX_MODEL`, `VOICEBOX_VOICE`; si la voz no existe, el error lista las que ofrece).
- RTX 5060 Ti (Blackwell): su documentación dice que soporta sm_120 pero hay usuarios con el error `cudaErrorNoKernelImageForDevice` en instalaciones actualizadas; si falla, cae a CPU.
- VRAM por motor (solo da tamaños de descarga) y convivencia con Chatterbox/Kokoro del nodo en 8 GB: **usa un motor a la vez** (Voicebox y el nodo no se coordinan la VRAM).
- Calidad del español y velocidad con la frase de aceptación; si el campo `language` hace falta en este endpoint (no figura entre sus campos).
- No hay cancelación real en Voicebox: al cancelar, el nodo corta la conexión pero Voicebox puede terminar lo que ya empezó.

**Consentimiento:** una voz clonada **dentro de Voicebox** no pasa por el registro de «Voces» de StereoFace. Para clonar voces con trazabilidad, regístralas en StereoFace (Chatterbox) o anota la autorización antes de usarlas.
