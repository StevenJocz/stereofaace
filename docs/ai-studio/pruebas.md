# Pruebas

## Automáticas

| Suite | Comando | Cubre |
|---|---|---|
| TypeScript (Vitest + PGlite con las migraciones reales) | `npm test -- tests/aistudio.test.ts` | Permisos por los 7 roles, módulo apagado, nodos (token/hash/revocación/estado en línea), validación de trabajos, cola (reclamo concurrente, preferencia por modelo cargado, lease, cancelación, reintentos con espera, agotamiento, recuperación de nodo caído), audio (WAV/MP3, reemplazo de variante, borrado de archivo, rangos HTTP), muestras con consentimiento, rutas HTTP (401/403/CSRF/413/Range), contrato compartido con Python. **38 pruebas.** |
| Completa | `npm test`, `npx next typegen && npx tsc --noEmit`, `npx eslint`, `npx next build` | Que nada del proyecto existente se rompió |
| Python (sin GPU) | `cd ai-studio\node; .\.venv\Scripts\python -m pytest` | División de frases, normalización LUFS/true peak, recorte, pausas, WAV 24 bits/48 kHz, validación de salida, MP3, `atempo`, referencia, `ModelManager` (un modelo a la vez, VRAM, descarga por inactividad, sin bloqueo del latido), ejecutor con el proveedor `mock` (variantes, semillas reproducibles, cancelación, limpieza de temporales), cliente HTTP con servidor simulado, HTTPS obligatorio |

> **Las pruebas Python están escritas pero NO se ejecutaron** donde se desarrolló (sin Python). Ejecútalas en tu PC antes que nada (ver `continuar-en-mi-pc.md`) y corrige lo que falle: es esperable algún ajuste menor.

## Integración extremo a extremo (sin GPU)

0. El Editor, el Jingle Studio y Marcas **no necesitan nodo**: con el módulo activo se prueban directamente (sube un WAV/MP3 o usa el historial). Para un recorrido local: `next build` + `ALLOW_PGLITE=1 AI_STUDIO_ENABLED=1 AI_STUDIO_ROOT=<carpeta> next start` (el modo dev se recarga en bucle con PGlite).
1. `AI_STUDIO_ENABLED=1 npm run dev` y crea un admin (`npm run admin:create`).
2. En `/admin/ai-studio/nodo` crea un token.
3. En `ai-studio/node/.env`: `STEREOFACE_URL=http://localhost:3000`, el token, `ENABLE_MOCK=1`, `ENABLED_PROVIDERS=mock`.
4. `python -m stereoface_node serve` → el panel muestra «Nodo conectado».
5. Voice Studio → voz «Prueba (tono)» → Generar: debe pasar En cola → Generando → Listo con forma de onda y descargas. Apaga el nodo a mitad: el trabajo debe reaparecer en cola tras ~90 s.

## Prueba de aceptación de audio (en tu PC, con GPU)

Texto: «Siente la frecuencia. Vive la música. ¡Esto es StereoFace Radio!»

1. `python -m stereoface_node synth --provider kokoro --voice em_santa …` y luego con Chatterbox (+ muestra autorizada si la hay), 3 versiones cada una.
2. Escucha con auriculares: ¿masculina, grave, cálida, natural, profesional? ¿acento? ¿pronunciación de «StereoFace»? (si falla, ver Brand Studio: pronunciación preferida, Fase 3).
3. Rellena la tabla y pégala aquí.
4. Repite desde el panel (flujo completo) y compara tiempos.

### Resultados de rendimiento (rellenar)

| Fecha | Modelo | Carga (s) | Generación (s) | Audio (s) | RTF | VRAM pico (GB) | RAM nodo (GB) | LUFS | Pico (dBTP) | Valoración auditiva |
|---|---|---|---|---|---|---|---|---|---|---|
| | Kokoro em_alex | | | | | | | | | |
| | Kokoro em_santa | | | | | | | | | |
| | Chatterbox (sin muestra) | | | | | | | | | |
| | Chatterbox (con muestra) | | | | | | | | | |

`*-metrics.json` trae todos estos campos menos RAM y valoración.
