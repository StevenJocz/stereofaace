# API (interna)

Todas bajo `/api/ai-studio`. Respuestas JSON con `cache-control: no-store`; errores `{ "error": "mensaje seguro" }`. Con el módulo apagado: 404 (administrador) o 401 (nodo).

## Administrador (sesión + `Origin` propio en POST/PATCH/DELETE)

| Ruta | Función |
|---|---|
| `GET /status` | Nodos, proveedores disponibles, cola |
| `GET /jobs` · `POST /jobs` | Historial (30) · crear locución (`ttsParamsSchema`) → 201 |
| `GET /jobs/:id` · `POST /jobs/:id/cancel` | Detalle · cancelar (cola: inmediato; ejecución: aviso al nodo) |
| `GET /assets/:id[?download=1]` | Audio con `Range`; `DELETE` borra fila y archivo |
| `GET /voices` · `POST /voices` | Biblioteca · voz desde muestra (multipart: `sample`, `name`, `gender`, `language`, `accent`, `description`, `consentHolder`, `consentStatement`, `consentConfirmed=true`) |
| `PATCH /voices/:id` · `DELETE /voices/:id` | `{favorite}` · eliminar voz de muestra permanentemente |
| `POST /assets/:id/approve` | `{category: jingle|comercial|locucion|otro, name?}` → aprueba la versión y, si hay destino (AzuraCast/carpeta/Azure), la envía (AzuraCast: solo MP3); devuelve el estado por archivo (`done`/`failed`/`skipped`). Reintentable |
| `GET /style-refs` · `POST /style-refs` | Jingles de referencia · subir (multipart: `audio` MP3/WAV ≤ 25 MB, `name`, `rightsConfirmed=true`) |
| `DELETE /style-refs/:id` | Borra la referencia (fila y archivo) |
| `POST /creations` | Guarda un audio hecho en el navegador (multipart: `wav`, `mp3`, `name`, `source=jingle|editor`, `lufs?`) como trabajo `creation` terminado → 201 `{jobId}`. El servidor valida WAV y MP3 reales |
| `DELETE /creations/:id` | Borra la creación (trabajo, filas y archivos) |
| `GET /jobs?kind=tts|creation` | El historial se puede filtrar por tipo |
| `GET /brands` · `POST /brands` | Perfiles de marca · crear (`brandSchema`; nombre único → 409) |
| `PATCH /brands/:id` · `DELETE /brands/:id` | Editar · borrar |
| `POST /nodes` · `DELETE /nodes/:id` | Crear (devuelve `token` una vez) · revocar |

Códigos: 400 validación · 401 sin sesión · 403 permiso/origen · 404 · 409 estado · 413 tamaño · 429 cola llena.

## Nodo (`Authorization: Bearer sfn_…`)

| Ruta | Cuerpo → respuesta |
|---|---|
| `POST /node/heartbeat` | `NodeStatus` (+`activeJobId`) → `{ok, cancel:[jobId]}`. Recupera trabajos con lease vencido y renueva el activo. |
| `POST /node/claim` | `{providers, loadedProvider}` → `{job: ClaimedJob}` o **204** |
| `POST /node/jobs/:id/progress` | `{progress 0-100, message}` → `{cancel}` |
| `PUT /node/jobs/:id/assets?variant&format=wav\|mp3&seed&lufs&truePeakDb&durationSec` | cuerpo binario → `{id}` (reemplaza la misma variante/formato) |
| `POST /node/jobs/:id/complete` | `{metrics}` (exige ≥1 WAV) |
| `POST /node/jobs/:id/fail` | `{error, retryable, cancelled}` → `{willRetry}` |
| `GET /node/assets/:id` | Muestra de referencia (solo con un trabajo suyo que use esa voz) |

Esquemas: `src/modules/aistudio/contracts.ts` (Zod) ⇄ `ai-studio/node/stereoface_node/contracts.py` (pydantic); ejemplo compartido: `ai-studio/contract/claimed-job.json`.

## API local del nodo (`127.0.0.1:8765`)

`GET /health` (GPU, CUDA/arquitecturas, proveedores, último error) · `POST /v1/tts` (síntesis local de diagnóstico, 409 si hay un trabajo en curso).
