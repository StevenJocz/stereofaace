# Arquitectura

## Piezas

```
┌────────────── Servidor StereoFace (Docker) ─────────────┐      ┌──────────── PC con GPU (Windows 11) ───────────┐
│ Next.js 16  ── /admin/ai-studio  (UI, solo admin)        │      │ stereoface-node (Python 3.12, FastAPI)          │
│   src/modules/aistudio  (servicios, Zod, RBAC)           │ HTTPS│  worker: claim → synth → post → upload          │
│   src/app/api/ai-studio (rutas finas)                    │◄─────│  heartbeat: telemetría + avisos de cancelación  │
│ PostgreSQL: ai_nodes · ai_jobs · ai_assets · ai_voices   │ (sale│  ModelManager: UN modelo en VRAM a la vez       │
│ Volumen privado /data/ai-studio (audios y muestras)      │ solo)│  providers/: kokoro · chatterbox · mock         │
└──────────────────────────────────────────────────────────┘      │  API local 127.0.0.1:8765 (diagnóstico)         │
                                                                  └─────────────────────────────────────────────────┘
```

**Un solo repositorio, un solo despliegue web.** El servicio de IA vive en `ai-studio/node/` y NO se despliega en el servidor: corre en el PC con GPU.

## Decisiones

| Decisión | Por qué |
|---|---|
| El nodo hace *pull* (sondeo saliente), no el servidor *push* | No se expone el PC; si está apagado, los trabajos esperan en la cola; no hace falta VPN ni abrir puertos. |
| Cola en **PostgreSQL** (`FOR UPDATE SKIP LOCKED`), sin Redis | El repo ya usa PostgreSQL; la carga es de un administrador, no de miles de usuarios. Redis/BullMQ (previsto en ARCHITECTURE.md para el motor de noticias) no hace falta. |
| **Arrendamiento (lease)** de 90 s renovado con cada progreso/latido | Si el nodo se apaga o pierde red, el trabajo vuelve solo a la cola (con espera creciente 15 s · 30 s · 60 s) sin proceso de limpieza aparte. |
| Reintentos: 3 intentos; fallo transitorio (OOM, carga) reintenta, fallo permanente (texto, modelo ausente) no | Recuperación de errores sin bucles infinitos. |
| Cancelación cooperativa | La cola cancela al instante; en ejecución se marca y el nodo se entera en el siguiente progreso/latido (≤10 s) y se detiene entre frases. |
| **Un modelo pesado a la vez** (`ModelManager`) | 8 GB de VRAM: descarga el anterior, verifica VRAM libre + margen antes de cargar, descarga tras 5 min de inactividad. El servidor además prefiere dar al nodo trabajos del modelo ya cargado. |
| Proveedores intercambiables (`TTSProvider`) | Añadir un modelo = una clase en `providers/` + una entrada en el catálogo (`src/modules/aistudio/providers.ts`). Nada más cambia. |
| Contratos con Zod (TS) y espejo pydantic (Python) | Un fixture compartido (`ai-studio/contract/claimed-job.json`) lo validan ambas pruebas. |
| Audio privado | Carpeta `/data/ai-studio` aparte de `/data/media` (pública); solo se sirve por `/api/ai-studio/assets/:id` con sesión de administrador. |
| Módulo apagable | `AI_STUDIO_ENABLED≠1`: menú oculto, páginas y API responden 404, nodos no autentican. |
| Nunca publicar solo | Fase 1 no publica nada. La integración con la radio (fase 7) será un botón explícito del administrador sobre audios aprobados. |

## Ciclo de vida de un trabajo

1. Admin → `POST /api/ai-studio/jobs` (Zod valida texto ≤1500, voz existente, tope de cola 25) → estado `queued`.
2. Nodo → `POST /node/claim {providers, loadedProvider}`: transacción con `SKIP LOCKED`; pasa a `running`, `attempts+1`, lease 90 s. Responde la voz resuelta (+ referencia con sha256 si la hay).
3. Nodo: carga el modelo si hace falta → divide el guion en frases → sintetiza (semilla = base+variante) → recorta silencios → une con pausas → (velocidad por FFmpeg si el modelo no la trae) → 48 kHz → normaliza a LUFS objetivo con techo de true peak −1 dBTP → WAV 24 bits → valida (NaN, silencio, recorte, duración) → MP3 192 k.
4. Nodo: sube cada WAV y MP3 (`PUT /node/jobs/:id/assets`); el servidor **vuelve a validar** (cabecera WAV real, firma MP3), guarda con escritura atómica y mide la duración él mismo.
5. Nodo → `complete {metrics}` (tiempos, RTF, VRAM pico, modelo). Sin al menos un WAV el servidor rechaza completar.
6. UI sondea cada 2,5 s: progreso, forma de onda real (decodifica el WAV en el navegador), descarga WAV/MP3.

## Estados que ve el administrador

- **Nodo conectado** (último latido ≤ 60 s): GPU, VRAM libre, modelo cargado, cola.
- **Nodo desconectado**: aviso ámbar «los trabajos quedan en cola…». Se pueden seguir creando trabajos.
- Por proveedor: disponible / «Falta espeak-ng» / «Sin pesos»…

## Qué se reutilizó del proyecto

`getCurrentUser`/`requirePermission` (sesión), `can/assertCan` (RBAC), `recordAudit`, `sameOrigin` (CSRF), `DomainError`, `storeBytesAtomically`/`readStoredMedia` (almacenamiento con clave uuid), `validateAudioUpload` (firmas de audio), Drizzle + migraciones, PGlite en pruebas, clases CSS (`panel`, `mono`, `btn`, `input`) y el menú del panel. No se cambió ninguna tecnología.
