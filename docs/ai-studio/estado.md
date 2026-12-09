# Estado de implementación — 2026-12-09

Rama: `feature/ai-studio` (sin fusionar, sin desplegar). Módulo apagado por defecto.

## Verificación realizada (máquina sin GPU ni Python)

`npm test`: **950 pruebas / 100 archivos en verde** (38 nuevas de AI Studio) · `tsc --noEmit` sin errores · `eslint` sin errores (1 aviso previo en `RadioBar.tsx`) · `next build` compila y genera las rutas `/admin/ai-studio*`.

## Hecho (código y pruebas TypeScript verificadas)

- Permiso `aistudio` solo para `admin`/`superadmin`; entrada «AI Studio» en el menú lateral (solo si el módulo está activo).
- Migración `0019_ai_studio` (4 tablas nuevas).
- Servicios: nodos y tokens, cola con lease/reintentos/cancelación, voces con consentimiento, almacenamiento privado de audio, validación WAV/MP3.
- 16 rutas API (admin y nodo) con CSRF, límites y errores seguros.
- UI: Resumen, **Voice Studio** (texto, voz, idioma/acento, velocidad, expresividad, fidelidad, versiones, semilla, nivel LUFS; historial con progreso, cancelar, reutilizar parámetros, forma de onda real, WAV/MP3), **Voces** (favoritas, voz desde muestra con consentimiento, eliminación permanente), **Nodo de IA** (tokens, estado, revocar).
- Nodo Python (`ai-studio/node/`): contratos, configuración con HTTPS obligatorio, detección de GPU/CUDA/sm_120, `ModelManager`, proveedores Kokoro/Chatterbox/mock, ejecutor (frases → pausas → velocidad → 48 kHz → LUFS/true peak → WAV 24 bits → MP3), cliente con reintentos y errores diferenciados, worker con latidos independientes, API local, CLI `check`/`synth`/`serve`, scripts de instalación.
- Infra opcional: Nginx (`/api/ai-studio/` hasta 80 MB), volumen y variables en `docker-compose.yml`, `.gitignore` para modelos/pesos/trabajo.

## NO verificado (importante)

| Qué | Por qué |
|---|---|
| **Todo el nodo Python** (pytest y ejecución) | La máquina de desarrollo no tenía Python y no se instaló. El código está escrito con cuidado pero es **código sin ejecutar**. |
| Calidad de voz, español colombiano, tiempos, VRAM real | Sin GPU NVIDIA en esa máquina; ningún modelo se descargó ni ejecutó. |
| APIs de `kokoro` y `chatterbox` | Escritas según su documentación pública (`KPipeline(lang_code="e")`, `ChatterboxMultilingualTTS.from_pretrained(...).generate(text, language_id, audio_prompt_path, exaggeration, cfg_weight)`); pueden haber cambiado de versión. |
| PyTorch estable con `sm_120` | La búsqueda no lo confirmó; `check_gpu.py` lo comprueba. |
| La interfaz en un navegador | Compila (tsc, eslint, build) pero no se abrió; falta revisión visual, responsive y con lector de pantalla. |
| Migración sobre PostgreSQL real | Probada con PGlite (mismo SQL), no con `pg`. |
| `docker build`, Nginx, Cloudflare con subidas de 80 MB | Igual que lo ya pendiente en PROGRESS.md. |

## Limitaciones conocidas (diseño de la Fase 1)

- Sin control de tono (pitch) ni emoción en Kokoro; Chatterbox no tiene velocidad nativa (se usa `atempo`).
- «Acento colombiano» no es un interruptor: requiere una muestra autorizada (ver `modelos.md`).
- La muestra de referencia se convierte a 24 kHz mono y se limita a 40 s; la limpieza de ruido con DeepFilterNet y el análisis de calidad llegan en la Fase 3; grabar desde el micrófono del navegador también (hoy se sube un archivo).
- Un solo trabajo a la vez por nodo; un solo nodo activo recomendado.
- El historial muestra los últimos 30 trabajos; sin paginación ni búsqueda.
- Los audios no se borran solos; sin monitoreo de disco del servidor.
- `approved` existe en la tabla pero aún no hay botón «Aprobar» ni envío a la radio (Fase 7).
- El planificador (AI Producer, Ollama), Jingle/Music/SFX/Editor/Mastering/Stems: no empezados.

## Añadido después (misma rama)

- Prompt de estilo de voz (reglas, sin IA) + jingle de referencia (nivel/duración) + selector de voces en tarjetas + reproducción exclusiva (solo suena un audio a la vez).
- Aprobar y enviar a la biblioteca de **AzuraCast** (destino principal; reutiliza el cliente y la clave de «Ajustes del estudio»), o a carpeta / Azure Blob; apagado por defecto. Probado con AzuraCast, carpeta y Azure **simulados**; **no probado contra el AzuraCast real** (hace falta activar `AI_STUDIO_EXPORT_DRIVER=azuracast` y una clave con permiso de biblioteca).
- Migración `0020_ai_studio_approval` (columnas nuevas en `ai_assets`).
- Pendiente de ejecutar en el PC con GPU: las pruebas Python nuevas del audio de referencia (necesitan FFmpeg).
- Proveedor opcional `voicebox` (cliente de la API local de Voicebox, con `instructions` para el prompt de voz). Escrito según su documentación oficial y probado con un servidor simulado; **no probado contra Voicebox real**. Pruebas Python sin ejecutar (sin Python en esta máquina).

## Interfaces completas (Jingle Studio, Editor, Marcas, Módulos)

Verificado en esta máquina: 986 pruebas en verde, `tsc`, `eslint` y `next build` limpios, y recorrido en un navegador real (producción local) del Editor, el Jingle Studio, Marcas → Voice Studio, el guardado y la descarga. **No necesitan el nodo ni la GPU**: funcionan ya.

- **Motor de audio** (`src/modules/aistudio/dsp.ts`, probado con valores de referencia de la norma): sonoridad ITU-R BS.1770-4 (un seno de 997 Hz a −20 dBFS mide −23,0 LUFS mono / −20,0 estéreo), recorte, fundidos de coseno, ganancia, normalización con techo de pico (baja la ganancia en vez de recortar), mezcla con ducking (voz detectada por envolvente RMS, ataque/recuperación suaves), WAV 16/24 bits.
- **Editor de audio** (`/admin/ai-studio/editor`): cargar del historial o subir un archivo (hasta 10 min), recorte, fundidos, ganancia y normalización LUFS; vista previa con forma de onda real y medidas antes/después.
- **Jingle Studio** (`/admin/ai-studio/jingle`): una locución (de Voice Studio o archivo) sobre una cama musical **que aportas tú** (casilla obligatoria de derechos), con entrada de la voz, nivel, ducking, recuperación, cola y fundidos. Avisa si la cama es más corta que el jingle o si el pico impide llegar a los LUFS pedidos.
- **Guardado**: el navegador genera WAV 24 bits + MP3 192 kbps (`@breezystack/lamejs`, LGPL-3.0) y los sube a `POST /api/ai-studio/creations` como un trabajo `creation` ya terminado; desde ahí se aprueban y envían a AzuraCast igual que lo del nodo. El servidor valida el contenido real de ambos archivos y no confía en la sonoridad declarada para nada de seguridad.
- **Marcas** (`/admin/ai-studio/marcas`): nombre, frase, guía de tono, voz, idioma, velocidad, sonoridad, estilo y frase de ejemplo. «Usar en Voice Studio» rellena el formulario (el selector «Marca» también está dentro de Voice Studio). Migración `0021_ai_studio_brands`.
- **Módulos** (`/admin/ai-studio/modulos`): estado real de Música, Efectos, Stems, AI Producer y Masterización: modelo candidato, licencia, VRAM y qué falta. **Sin botones ni funciones simuladas.**

Limitaciones de esta entrega:
- El Jingle Studio **no genera música**; mezcla la tuya. La música con IA (ACE-Step) queda para cuando se instale y pruebe en el PC con GPU.
- La «sonoridad» es BS.1770 (mismo método que pyloudnorm) pero **no es true peak**: el techo de −1 dBFS es de muestra. No hay compresor, limitador ni EQ/reverb: la masterización de radio sigue pendiente (Fase 2 en el nodo).
- La casilla de derechos de la música es una confirmación de interfaz; no se guarda en la base de datos.
- El resultado máximo es ~80 MB de WAV (≈4 min estéreo a 24 bits); más largo se rechaza con un aviso.
- Sin multipista, sin deshacer, sin edición de la forma de onda con el ratón: es un editor sencillo.
- Probado con el Chrome embebido; sin revisar con lector de pantalla ni en Safari/Firefox. La codificación MP3 y la decodificación dependen del navegador.
- El historial y «Mis creaciones» solo muestran los últimos 30/100 trabajos.
