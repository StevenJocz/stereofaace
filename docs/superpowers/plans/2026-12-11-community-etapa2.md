# Salas de chat (etapa 2): Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `/salas` con lobby y salas que crean los administradores, cada una con hasta 3 jefes, moderadores y altavoces propios.

**Architecture:** Una sala es una `conversations` de tipo `room`; su equipo y sanciones viven en `room_members`. Todo el chat de la etapa 1 pasa a recibir la sala como parámetro, con General por defecto. Presencia en memoria junto a las conexiones SSE.

**Tech Stack:** Next.js 16 (App Router, `cacheComponents`), React 19, Drizzle + PostgreSQL (PGlite en pruebas), Zod, Vitest, SSE.

**Spec:** `docs/superpowers/specs/2026-12-11-community-etapa2-design.md`. Maquetas: `docs/community/maquetas/index.html`.

## Global Constraints

- Antes de escribir código de Next, leer la guía pertinente en `node_modules/next/dist/docs/` (`AGENTS.md`).
- Migraciones solo aditivas. Sin push ni despliegue. Un commit local por tarea. No tocar `docs/emisora/`.
- Permisos en el servidor. Ninguna respuesta pública incluye `clientId` ni ids de cuenta.
- Sin datos inventados: ni cifras, ni canciones, ni usuarios.
- Textos de interfaz en español. Accesible con teclado; respetar `prefers-reduced-motion`.
- El panel flotante, `DeskChat`, los pedidos de canciones y los GIF siguen funcionando sin cambios para quien los usa.
- Cada tarea termina con `npm test`, `npm run typecheck` y `npm run lint` sin errores.
- Frecuencias: `88.1` General, `94.5` Electrónica, `101.3` Indie. Slugs: `general`, `electronica`, `indie`.

## Review Focus

1. Un mensaje, borrado o estado de una sala nunca llega a quien está en otra.
2. Moderar un mensaje usando el id de otra sala actúa sobre la sala del mensaje o falla; nunca sobre otro mensaje.
3. El jefe o moderador de una sala no puede ver ni actuar sobre nada de otra sala (probado en el servidor).
4. Con el panel flotante y `/salas` abiertos a la vez, ambos funcionan y la presencia cuenta a la persona una vez.
5. Una sala archivada o que deja de ser pública con gente dentro deja de entregar mensajes sin recargar.
6. Un Space sin publicar o desactivado no expone avatar, géneros ni enlace en la ficha ni en presencia.

---

### Task 1: Datos y administración de salas

**Files:**
- Modify: `src/modules/chat/schema.ts`, `src/lib/rbac.ts`
- Create: `drizzle/0021_salas.sql` (con `npm run db:generate`; añadir a mano los datos), `src/modules/chat/rooms.ts`
- Test: `tests/rooms-rooms.test.ts`

**Interfaces:**
- Produces: recurso RBAC `room` (solo `superadmin` y `admin`); `Room = { id, slug, title, frequency, description, rules, publicRead, speakersOnly, position, archived }`; `listRooms(db, { signedIn, includeArchived? }): Promise<Room[]>`; `getRoom(db, slug, { signedIn }): Promise<Room>`; `createRoom(db, actor, raw): Promise<Room>`; `updateRoom(db, actor, id, raw): Promise<void>`; `setRoomArchived(db, actor, id, archived): Promise<void>`.
- `columns`: `frequency`, `description`, `rules` (text), `publicRead` (boolean, true), `position` (int, 0), `archivedAt` (timestamptz).
- La misma migración crea `roomMembers` (`conversation_id`, `user_id`, clave primaria el par; `role` «boss», «moderator», «speaker» o nulo; `muted_until`, `banned_at`, `banned_by`) y copia a General los `chat_members.role` actuales.
- La misma migración crea `userBlocks` (`id` serial, `blocker_id`, `blocked_id`, `created_at`, único por par) y `messageReports` (`id` uuid, `message_id` → `messages.id`, `reporter_id`, `reason`, `detail`, `status` «open», `created_at`, único `(message_id, reporter_id)`).
- Límites Zod: título 2 a 40, slug `^[a-z0-9-]{2,30}$`, frecuencia `^\d{2,3}\.\d$`, descripción hasta 200, reglas hasta 500.

- [ ] **Step 1: Pruebas que fallan**

```ts
expect((await listRooms(db, { signedIn: false })).map((r) => r.slug)).toEqual(["general", "electronica", "indie"]);
await expect(createRoom(db, locutor, valid)).rejects.toThrow(ForbiddenError);
await expect(createRoom(db, admin, { ...valid, slug: "indie" })).rejects.toMatchObject({ code: "room_exists" });
await setRoomArchived(db, admin, techno.id, true);
await expect(getRoom(db, "techno", { signedIn: true })).rejects.toMatchObject({ code: "not_found" });
await expect(setRoomArchived(db, admin, GENERAL_ID, true)).rejects.toMatchObject({ code: "room_protected" });
// publicRead false: signedIn false → code "auth_required"
```

- [ ] **Step 2:** `npx vitest run tests/rooms-rooms.test.ts` → FAIL.
- [ ] **Step 3:** Implementar. La migración inserta Electrónica (`…0002`) e Indie (`…0003`) con el mismo patrón de id que `GENERAL_ID` y actualiza General. Crear, editar y archivar registran auditoría `room.*` y publican `state` de esa sala.
- [ ] **Step 4:** Suite, tipos y lint en verde.
- [ ] **Step 5:** `git commit -m "feat(salas): salas administrables"`.

### Task 2: El chat funciona por sala

**Files:**
- Modify: `src/modules/chat/{service,hub,stream,http,conversations}.ts`, `src/app/api/chat/{messages,stream,moderate}/route.ts`, `src/ui/chat/useChatStream.ts`
- Test: `tests/rooms-chat.test.ts`

**Interfaces:**
- Consumes: `getRoom`.
- Produces: `postMessage`, `listMessages`, `listRemoved`, `getSpeakersOnly`, `setSpeakersOnly` aceptan `roomId?: string` (por defecto `GENERAL_ID`). `HubEvent` `message`, `delete` y `state` llevan `roomId`. Rutas aceptan `?room=<slug>` (GET) y `room` en el cuerpo (POST); sin él, `general`. `useChatStream(open, room = "general")`.
- `messageAuthor(db, seq)` y `deleteMessage` devuelven y usan la sala del propio mensaje (`seq` es único).

- [ ] **Step 1: Pruebas que fallan**

```ts
await postMessage(db, { ...ana, text: "techno", roomId: indie.id });
expect((await listMessages(db, {})).messages).toHaveLength(0);              // General
expect((await listMessages(db, { roomId: indie.id })).messages).toHaveLength(1);
// stream de general no emite "message" ni "delete" de indie
// borrar desde la ruta un seq de indie publica delete con roomId indie
// sala privada sin sesión: GET messages y stream → 401
// sala archivada con stream abierto: tras "state", no llegan más mensajes
```

- [ ] **Step 2:** FAIL. **Step 3:** implementar (el stream filtra por `roomId` y vuelve a pasar por `getRoom` en cada `state`). Los pedidos de canciones siguen escribiendo en General. **Step 4:** verde. **Step 5:** `git commit -m "feat(salas): chat por sala"`.

### Task 3: Equipo por sala

**Files:**
- Modify: `src/modules/chat/{roles,moderation,service,stream,http}.ts`, `src/ui/chat/{MessageMenu.tsx,chat-client.ts}`, `src/app/api/chat/moderate/route.ts`
- Test: `tests/rooms-team.test.ts`; adaptar `tests/chat-roles*.test.ts` y las de moderación

**Interfaces:**
- Consumes: `roomMembers`, `roomId` de Task 2.
- Produces: `ChatRole = "admin" | "boss" | "moderator" | "speaker" | "member"`; `ChatPowers` conserva sus campos y `canManageRoles` pasa a ser `assignable: ("boss" | "moderator" | "speaker")[]`; `chatPowers(db, user, roomId = GENERAL_ID)`; `setRoomRole(db, actor, roomId, userId, role | null)` (reemplaza `setChatRole`); `banUser(db, actor, roomId, userId, { everywhere? })`, `unbanUser`, `listSanctioned(db, actor, roomId)`, `listTeam(db, actor, roomId): Promise<{ id: string; nickname: string; username: string | null; role }[]>`; acción `role` de la ruta admite `{ messageId }` o `{ username }`.
- Reglas: admin asigna los tres; jefe asigna `moderator` y `speaker` y no toca a otros jefes ni a administradores; máximo 3 `boss` por sala, comprobado en el servidor dentro de una transacción que bloquea la fila de la sala (`FOR UPDATE`), error `room_boss_limit`; `everywhere` solo admin (usa `chat_members.banned_at`); silencios nuevos en `room_members.muted_until` (`chat_mutes` y `chat_members.banned_at` siguen valiendo en todas); `studio:update` modera solo `GENERAL_ID`. Insignia «Jefe». Color por rango en `src/ui/chat/roles.css` (importado por el panel flotante y las salas): variables `--role-admin` (#c6ff00), `--role-boss` (#ffb020), `--role-moderator` (#9b6bff), `--role-speaker` (#38d6ff), con variantes del tema claro de contraste 4.5:1 o más; clase `role-<rol>` en avatar, nombre y etiqueta.

- [ ] **Step 1: Pruebas que fallan**

```ts
await setRoomRole(db, admin, indie, jefe.id, "boss");
await setRoomRole(db, jefe, indie, mod.id, "moderator");
await expect(setRoomRole(db, jefe, indie, otro.id, "boss")).rejects.toThrow(ForbiddenError);
await expect(setRoomRole(db, jefe, electronica, otro.id, "speaker")).rejects.toThrow(ForbiddenError);
await expect(setRoomRole(db, mod, indie, otro.id, "speaker")).rejects.toThrow(ForbiddenError);
await expect(banUser(db, mod, indie, jefe.id)).rejects.toMatchObject({ code: "chat_protected" });
await banUser(db, mod, indie, otro.id);
await expect(postMessage(db, { ...otroId, text: "x", roomId: indie })).rejects.toMatchObject({ code: "chat_banned" });
await expect(postMessage(db, { ...otroId, text: "x" })).resolves.toBeTruthy(); // General
await setRoomRole(db, admin, indie, jefe2.id, "boss");
await setRoomRole(db, admin, indie, jefe3.id, "boss");
await expect(setRoomRole(db, admin, indie, nuevo.id, "boss")).rejects.toMatchObject({ code: "room_boss_limit" });
await setRoomRole(db, admin, indie, jefe.id, "boss"); // repetir a quien ya es jefe no cuenta doble
await expect(banUser(db, jefe, indie, jefe2.id)).rejects.toMatchObject({ code: "chat_protected" });
await expect(setRoomRole(db, jefe, indie, jefe2.id, null)).rejects.toThrow(ForbiddenError);
```

- [ ] **Step 2:** FAIL. **Step 3:** implementar; cada cambio registra auditoría y publica `me`. El evento `me` se calcula con la sala del flujo. **Step 4:** verde. **Step 5:** `git commit -m "feat(salas): equipo por sala"`.

### Task 4: Presencia

**Files:**
- Create: `src/modules/chat/presence.ts`
- Modify: `src/modules/chat/stream.ts`, `src/modules/spaces/{schema,profile}.ts` (`showOnline`), formulario de privacidad en `src/ui/spaces/`
- Test: `tests/rooms-presence.test.ts`

**Interfaces:**
- Produces: `join(roomId, key, userId | null): () => void`; `countByRoom(): Map<string, number>`; `userIdsIn(roomId): string[]`; `peopleIn(db, roomId, viewerId | null): Promise<Person[]>` con `Person = { nickname, username | null, avatarUrl | null, verified, role | null }`; `followedOnline(db, viewerId): Promise<Person[]>`. `SpacePrivacy.showOnline: boolean` (por defecto `true`; `z.boolean().default(true)`).
- `key` es el id de cuenta o la IP, para contar a cada persona una vez por sala.

- [ ] **Step 1: Pruebas que fallan**

```ts
const a = join(r, "u1", u1); const b = join(r, "u1", u1);
expect(countByRoom().get(r)).toBe(1);
a(); expect(countByRoom().get(r)).toBe(1); b(); expect(countByRoom().get(r) ?? 0).toBe(0);
// showOnline false: cuenta 1, peopleIn no lo incluye
// Space en borrador: username null y avatarUrl null; desactivado: no aparece
// followedOnline no incluye a quien no sigo
// JSON.stringify(peopleIn(...)) no contiene el id de cuenta
```

- [ ] **Step 2:** FAIL. **Step 3:** implementar; el stream llama a `join` al abrir y a su salida al cerrar. **Step 4:** verde. **Step 5:** `git commit -m "feat(salas): presencia"`.

### Task 5: Fichas y bloqueo

**Files:**
- Create: `src/modules/chat/blocks.ts`, `src/modules/chat/cards.ts`, `src/app/api/rooms/{profile,blocks}/route.ts`; migración `user_blocks` dentro de `0021` ya creada en Task 1
- Modify: `src/modules/chat/{service,stream}.ts`, `src/modules/spaces/follows.ts`
- Test: `tests/rooms-blocks.test.ts`

**Interfaces:**
- Produces: `block(db, userId, target: { message: number } | { username: string })`, `unblock(db, userId, blockId: number)`, `listBlocked(db, userId): Promise<{ id: number; nickname: string }[]>` (`user_blocks.id` serial, para no exponer ids de cuenta), `blockedIds(db, userId): Promise<Set<string>>`; `profileCard(db, viewerId | null, target): Promise<{ nickname, username | null, avatarUrl | null, verified, genres: string[], following: boolean }>`.
- `user_blocks`: `id` serial, `blocker_id`, `blocked_id`, `created_at`, único `(blocker_id, blocked_id)`. La tabla se define en Task 1.

- [ ] **Step 1: Pruebas que fallan**

```ts
await block(db, ana.id, { message: m.id });
expect((await listMessages(db, { viewerId: ana.id })).messages).toHaveLength(0);
expect((await listMessages(db, { viewerId: luis.id })).messages).toHaveLength(1);
expect(await isFollowing(db, ana.id, bob.id)).toBe(false);
await expect(follow(db, bob.id, "ana")).rejects.toMatchObject({ code: "not_found" });
// el stream de ana no emite mensajes de bob; sus anuncios sí
// no puedo bloquearme: code "self_block"
// profileCard de Space en borrador: username null, genres []
```

- [ ] **Step 2:** FAIL. **Step 3:** implementar; `POST` con `sameOrigin` y `rateLimit`. **Step 4:** verde. **Step 5:** `git commit -m "feat(salas): fichas y bloqueo"`.

### Task 6: Reportes

**Files:**
- Create: `src/modules/chat/reports.ts`, `src/app/api/rooms/reports/route.ts`
- Test: `tests/rooms-reports.test.ts`

**Interfaces:**
- Produces: `reportMessage(db, userId, { messageId, reason, detail? })`, `listMessageReports(db, actor): Promise<{ id, messageId, room, nickname, body, reason, detail, at }[]>`, `closeMessageReport(db, actor, id)`; jefe y moderadores solo los de sus salas. Motivos: `REPORT_REASONS` de Spaces. Detalle hasta 300.

- [ ] **Step 1: Pruebas que fallan**

```ts
await reportMessage(db, ana.id, { messageId: m.id, reason: "spam" });
await reportMessage(db, ana.id, { messageId: m.id, reason: "spam" });
expect(await listMessageReports(db, moderador)).toHaveLength(1);
await expect(listMessageReports(db, miembro)).rejects.toThrow(ForbiddenError);
// moderador de indie no ve ni cierra reportes de electrónica; admin ve todos
// mensaje de sala que el usuario no puede leer: code "not_found"
```

- [ ] **Step 2:** FAIL. **Step 3:** implementar; 10 reportes por hora y cuenta; cerrar registra auditoría. **Step 4:** verde. **Step 5:** `git commit -m "feat(salas): reportes de mensajes"`.

### Task 7: Panel de administración

**Files:**
- Create: `src/app/(admin)/admin/(panel)/salas/{page.tsx,actions.ts}`, `src/ui/admin/RoomForms.tsx`
- Modify: `src/ui/admin/{nav.ts,AdminSidebar.tsx}` (entrada «Salas»)
- Test: `tests/rooms-admin.test.ts`

**Interfaces:** Consumes Tasks 1, 3 y 6. La página exige `room:manage` para salas y asigna el equipo (jefe incluido) con `setRoomRole` y `listTeam`; la cola de reportes usa `listMessageReports`.

- [ ] Prueba que falla: `navFor` muestra «Salas» a `admin` y no a `editor`. Implementar siguiendo `/admin/spaces`. Verde. `git commit -m "feat(salas): panel de salas"`.

### Task 8: Lobby, sala y móvil

**Files:**
- Create: `src/app/(rooms)/salas/{layout.tsx,page.tsx,[sala]/page.tsx}`, `src/ui/rooms/{Shell,Lobby,Room,ProfileSheet}.tsx`, `src/ui/rooms/rooms.css`, `src/app/api/rooms/lobby/route.ts`
- Modify: `src/ui/Header.tsx` (`{ href: "/salas", label: "Salas" }`); extraer de `ChatPanel.tsx` la lista y el redactor a `src/ui/chat/{MessageList,Composer}.tsx` y usarlos en ambos
- Test: `tests/rooms-lobby.test.ts`

**Interfaces:**
- Produces: `GET /api/rooms/lobby` → `{ rooms: (Room & { online: number })[], following: Person[], enabled: boolean }`. «Qué suena» sale de `GET /api/radio/nowplaying`. La sala usa `useChatStream(true, slug)`; el hello y un evento `presence` (como mucho uno cada 5 s) traen `people`.

- [ ] **Step 1:** Prueba que falla de `lobbyData`: salas privadas ausentes sin sesión; `online` 0 sin conexiones; sin ids.
- [ ] **Step 2:** Implementar la interfaz según las maquetas, sin «Privados», «Grupos» ni «Mensaje». «Invitar» copia el enlace. Reglas fijadas arriba. Jefe y moderadores ven la barra de moderación; el jefe, además, «Equipo de la sala» (lista, nombrar por @usuario y quitar). Con `nowPlaying` nulo no hay tarjeta. Sala inexistente → `notFound()`.
- [ ] **Step 3:** Verde y `npm run build`. **Step 4:** `git commit -m "feat(salas): lobby y salas"`.

### Task 9: Historias de la sala

**Files:**
- Create: `src/modules/chat/stories.ts`, `src/app/api/rooms/stories/route.ts`, `src/app/api/rooms/stories/[id]/image/route.ts`, `src/ui/rooms/Stories.tsx`, `drizzle/0022_historias.sql` (con `drizzle-kit generate`)
- Modify: `src/modules/chat/schema.ts`, `src/ui/rooms/{Room.tsx,rooms.css}`
- Test: `tests/rooms-stories.test.ts`

**Interfaces:**
- Consumes: `chatPowers(db, user, roomId)`, `getRoom`, `blockedIds`, `media/storage.ts` y la validación por contenido de imágenes ya existente.
- Produces: `addStory(db, user, roomId, { file?: File, text?: string }, root)`, `listStories(db, roomId, viewerId | null, now?)`, `removeStory(db, user, id, root)`, `readStoryImage(db, id, signedIn, root)`, `purgeStories(db, root, now?)` (se llama al añadir y al listar).
- `room_stories`: `id`, `conversation_id`, `author_id`, `author_role`, `storage_key`, `mime`, `text`, `created_at`, `expires_at`. Archivo hasta 1,8 MB; texto hasta 200; 5 activas por persona y sala.

- [ ] **Step 1: Pruebas que fallan**

```ts
await expect(addStory(db, miembro, indie, { text: "hola" }, root)).rejects.toThrow(ForbiddenError);
const s = await addStory(db, altavoz, indie, { text: "Sesión a las 8" }, root);
expect(await listStories(db, indie, null)).toHaveLength(1);
expect(await listStories(db, indie, null, new Date(Date.now() + 25 * 3600_000))).toHaveLength(0);
await expect(removeStory(db, otroAltavoz, s.id, root)).rejects.toThrow(ForbiddenError);
// archivo que no es imagen: rechazado; sexta activa: code "story_limit"; texto con enlace: rechazado
// sala privada sin sesión: lista e imagen responden como "no autorizado"
// bloqueado oculto; la respuesta no contiene ids de cuenta
```

- [ ] **Step 2:** FAIL. **Step 3:** implementar; `POST`/`DELETE` con `sameOrigin` y `rateLimit`; visor a pantalla completa con teclado (flechas, Escape), sin avance automático si `prefers-reduced-motion`. **Step 4:** verde. **Step 5:** `git commit -m "feat(salas): historias"`.

### Task 10: Prueba en navegador y documentación

- [ ] Base temporal y sesiones de prueba solo en localhost, como en la etapa 1.
- [ ] Comprobar en escritorio y a 375 px: crear una sala, ponerle jefe, que el jefe nombre equipo, y entrar; mensajes no se cruzan; ficha, seguir, bloquear, reportar y cerrar reporte; visitante sin cuenta; subir, ver y borrar historias; la radio sigue al navegar.
- [ ] Actualizar `PROGRESS.md` con lo hecho y los pendientes humanos de la especificación.
- [ ] `git commit -m "docs: salas de chat, etapa 2"`.
