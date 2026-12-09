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

## Voicebox (jamiepine/voicebox) como motor alternativo — por evaluar

[Voicebox](https://github.com/jamiepine/voicebox) es un estudio de voz **local y de código abierto (MIT)** con API REST y servidor MCP; agrupa varios motores (Qwen3-TTS, Chatterbox Multilingual/Turbo, Kokoro, LuxTTS, TADA) y gestiona perfiles de voz. Es en buena parte lo mismo que ya usa el nodo (Chatterbox y Kokoro), con más motores.

**Idea de integración:** no sustituye a AI Studio (cola, aprobación, consentimiento, envío a AzuraCast, auditoría siguen en StereoFace); sería un proveedor más del nodo, `voicebox`, un cliente HTTP delgado hacia su API local (`127.0.0.1`). Así se aprovechan sus motores sin reescribir la carga de modelos.

**Sin verificar (hay que probarlo en el PC con GPU antes de escribir el proveedor):** puerto y endpoints exactos de la API (las fuentes discrepan: 17493 / 8000), si hay build para Windows o solo desde código fuente, calidad del **español** de cada motor (se anuncian 23 idiomas sin detallar), consumo de VRAM en 8 GB, licencia de los pesos de cada motor (la del programa es MIT; **no** implica que lo sea la de cada modelo, p. ej. Qwen3-TTS) y cómo gestiona la memoria si convive con nuestro `ModelManager` (conviene que solo uno de los dos cargue modelos a la vez).

**Regla que no cambia:** una voz clonada desde una muestra exige el consentimiento registrado en «Voces», se use el motor que se use.
