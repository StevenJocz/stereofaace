# Envío de música — plan de implementación

**Goal:** formulario público de envío de canciones y revisión por administración o locutores.

**Spec:** `docs/superpowers/specs/2026-12-14-envio-musica-design.md`

**Global Constraints:** permisos en el backend; migración solo aditiva; sin commits sin autorización; MP3 ≤ 20 MB, foto ≤ 5 MB; 3 envíos por IP y hora; 100 pendientes como máximo; el correo del artista nunca se publica.

**Review Focus:** doble aceptación; fallo de AzuraCast a medias; envío que queda en `processing`; archivo que no es MP3 con extensión `.mp3`; lectura de archivos sin sesión.

## Tarea 1: datos, permisos y validación
- Crear `src/modules/submissions/{schema,validators}.ts`; exportar en `src/db/schema.ts`; migración `0031`.
- `src/lib/rbac.ts`: recurso `submission`; locutor `submission:read` y `submission:review`.
- `src/ui/admin/nav.ts`: «Envíos».
- `submissionInputSchema`, `SONG_MAX = 20 MiB`, `PHOTO_MAX = 5 MiB`.

## Tarea 2: recepción
- `service.ts`: `createSubmission(db, raw, { song, photo }, root?) -> { id }`, `SUBMISSION_PENDING_MAX = 100`.
- `http.ts`: `submitHandler(db, request, root?) -> Response`; ruta `POST /api/submissions`.
- Pruebas `tests/submissions.test.ts`: archivos falsos, campo trampa, origen, tamaño, límite por IP.

## Tarea 3: revisión
- `review.ts`: `listSubmissions`, `getSubmission`, `reviewOptions`, `acceptSubmission(db, actor, id, choice, deps) -> { mailed }`, `rejectSubmission(db, actor, id, reason, deps) -> { mailed }`, `submissionFile(db, actor, id, kind, root?)`.
- `AzuraClient.setFileTags(path, title, artist)`.
- Pruebas `tests/submissions-review.test.ts` con `fetch` simulado.

## Tarea 4: interfaz
- `/enviar-musica`, `/admin/envios`, `/admin/envios/[id]`, ruta protegida de archivos; enlaces en `/artistas`, `/radio` y pie.

## Tarea 5: verificación
- `typecheck`, `lint`, `test`, recorrido en el navegador local.
