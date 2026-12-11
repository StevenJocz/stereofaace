# Chat de comunidad, fase 1: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Convertir el chat de la radio en un chat de comunidad en tiempo real, con roles, moderación, historial permanente y más emoticones.

**Architecture:** Se amplía `src/modules/chat`. Las escrituras pasan por los servicios, que publican eventos en un concentrador en memoria; una ruta SSE los entrega a los paneles abiertos. Los permisos del chat viven en un módulo propio y se comprueban en el servidor.

**Tech Stack:** Next.js 16.4.6, React, Drizzle + PostgreSQL (PGlite en pruebas), Zod, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-11-chat-comunidad-design.md`

## Global Constraints

- Antes de escribir código de Next.js, leer la guía en `node_modules/next/dist/docs/` (`AGENTS.md`).
- Rama `feat/chat-comunidad`, creada desde `main`. Migraciones aditivas: `0019` (hecha) y `0020`, generadas con `npm run db:generate`.
- No tocar ni añadir al commit `docs/emisora/`.
- Roles del chat: `admin`, `moderator`, `speaker`, `member`. No cambian el rol de la cuenta ni dan acceso al panel.
- `superadmin` y `admin` son administradores del chat. `locutor` (permiso `studio:update`) conserva la moderación.
- Mensaje: máximo 1000 caracteres, sin enlaces. Carga inicial: 50 mensajes.
- Los permisos se comprueban en el servidor. Ninguna respuesta pública incluye `clientId`.
- `DeskChat`, pedidos de canciones y GIF propios siguen funcionando.
- Textos de la interfaz en español.
- **Commits:** los pasos `git commit` solo se ejecutan con autorización del dueño. Sin push ni despliegue.
- Todo mensaje se lee y escribe en `messages`, siempre filtrado por conversación; nada nuevo escribe en `chat_messages`.
- Cada tarea termina con `npm test`, `npm run typecheck` y `npm run lint` sin errores.

## Review Focus

1. Mensajes o borrados que ocurren mientras el cliente está desconectado: al reconectar se ven los nuevos y desaparecen los borrados (tarea 6).
2. Más de 100 mensajes perdidos durante la desconexión: llegan todos, sin huecos (tarea 6).
3. A alguien le quitan el rol o lo expulsan con el chat abierto: pierde los controles sin recargar y el servidor rechaza sus acciones (tareas 5 y 6).
4. Pedido de canción en modo «solo altavoces» por un miembro: se registra, pero no publica tarjeta (tarea 4).
5. Texto con `:)` o `:D` pegado a otras palabras (`C:Downloads`, `(ver:D)`): no se convierte (tarea 8).

## Archivos

| Archivo | Responsabilidad |
|---|---|
| `src/modules/chat/roles.ts` (nuevo) | Rol en el chat y qué permite. |
| `src/modules/chat/moderation.ts` (nuevo) | Acciones de moderación, nombramientos y auditoría. |
| `src/modules/chat/hub.ts` (nuevo) | Concentrador de eventos en memoria. |
| `src/modules/chat/stream.ts` (nuevo) | Respuesta SSE. |
| `src/modules/chat/conversations.ts` (nuevo) | Sala General y quién accede a cada conversación. |
| `src/modules/chat/service.ts`, `http.ts`, `schema.ts` | Reglas de publicación, historial, rutas. |
| `src/app/api/chat/stream/route.ts`, `src/app/api/chat/moderate/route.ts` (nuevos) | Rutas. |
| `src/ui/chat/useChatStream.ts`, `MessageMenu.tsx` (nuevos) | Conexión y menú de moderación. |
| `src/ui/chat/ChatPanel.tsx`, `chat-client.ts`, `emojis.ts`, `src/ui/studio/DeskChat.tsx`, `src/app/globals.css` | Interfaz. |

---

### Task 1: Roles del chat

**Files:**
- Modify: `src/modules/chat/schema.ts`
- Create: `src/modules/chat/roles.ts`, `drizzle/0019_*.sql`
- Test: `tests/chat-roles.test.ts`

**Interfaces:**
- Produces:
  - Tabla `chatMembers` (`chat_members`): `userId` uuid PK → `users` (cascade), `role` text nulo (`'moderator'|'speaker'`), `bannedAt` timestamptz nulo, `bannedBy` uuid nulo → `users`, `...timestamps`.
  - `chatMessages.userId` (uuid nulo → `users`, set null) y `chatMessages.authorRole` (text nulo).
  - `type ChatRole = 'admin'|'moderator'|'speaker'|'member'`
  - `type ChatPowers = { role: ChatRole; canModerate: boolean; canAnnounce: boolean; canManageRoles: boolean; canSpeakRestricted: boolean }`
  - `chatPowers(db: Db, user: Actor): Promise<ChatPowers>`
  - `userIdOfClient(clientId: string): string | null` (inversa de `u` + uuid sin guiones)

- [ ] **Step 1: Escribir la prueba que falla** (`makeDb` de `./helpers`, usuarios creados como en `tests/chat.test.ts`)

```ts
const yes = { canModerate: true, canAnnounce: true, canManageRoles: true, canSpeakRestricted: true };
expect(await chatPowers(db, admin)).toEqual({ role: "admin", ...yes });
expect(await chatPowers(db, superadmin)).toEqual({ role: "admin", ...yes });
expect(await chatPowers(db, oyente)).toEqual({ role: "member", canModerate: false, canAnnounce: false, canManageRoles: false, canSpeakRestricted: false });
expect(await chatPowers(db, moderador)).toMatchObject({ role: "moderator", canModerate: true, canAnnounce: false, canManageRoles: false, canSpeakRestricted: true });
expect(await chatPowers(db, altavoz)).toMatchObject({ role: "speaker", canModerate: false, canAnnounce: true, canManageRoles: false, canSpeakRestricted: true });
expect(await chatPowers(db, locutor)).toMatchObject({ role: "member", canModerate: true, canSpeakRestricted: true, canManageRoles: false });
expect(userIdOfClient("u" + oyente.id.replace(/-/g, ""))).toBe(oyente.id);
expect(userIdOfClient("c5")).toBeNull();
```

- [ ] **Step 2:** `npx vitest run tests/chat-roles.test.ts` → FAIL (no existe `roles`).
- [ ] **Step 3:** Añadir tabla y columnas, ejecutar `npm run db:generate` e implementar `roles.ts`.
- [ ] **Step 4:** Misma orden → PASS.
- [ ] **Step 5:** `git commit -m "feat(chat): roles de moderador y altavoz"` (incluye la spec y este plan).

### Task 2: Modelo de conversaciones

**Files:**
- Create: `src/modules/chat/conversations.ts`, `drizzle/0020_*.sql`
- Modify: `src/modules/chat/schema.ts`, `service.ts`
- Test: `tests/chat-conversations.test.ts`

**Interfaces:**
- Produces:
  - `conversations`: `id` uuid PK, `slug` text único nulo, `kind` text (`'room'|'group'|'direct'`, por defecto `room`), `title` text, `speakersOnly` boolean (`false`), `...timestamps`.
  - `messages`: `id` uuid PK, `seq` bigserial único, `conversationId` uuid → `conversations` (cascade), `authorId` uuid nulo → `users` (set null), y de `chatMessages`: `clientId`, `nickname`, `verified`, `authorRole`, `kind`, `body`, `artist`, `note`, `gif`, `deletedAt`, `createdAt`. Índice `(conversation_id, seq)`.
  - `GENERAL_ID = "00000000-0000-4000-8000-000000000001"`
  - `assertRoomAccess(db: Db, conversationId: string): Promise<void>` lanza `DomainError("not_found", "Esa conversación no existe.")` si no existe o no es `room`.
- `chatMessages` sigue declarada en el esquema (con las columnas de `0019`) para que Drizzle no genere un borrado. `PublicMessage` no cambia.

- [ ] **Step 1: Prueba**

```ts
await assertRoomAccess(db, GENERAL_ID);
const [dm] = await db.insert(conversations).values({ kind: "direct", title: "privado" }).returning();
await expect(assertRoomAccess(db, dm.id)).rejects.toMatchObject({ code: "not_found" });
await db.insert(messages).values({ conversationId: dm.id, clientId: "c9", nickname: "Ana", body: "secreto" });
expect(JSON.stringify(await listMessages(db, {}))).not.toContain("secreto");
expect(JSON.stringify(await listMessagesAdmin(db, locutor, {}))).not.toContain("secreto");
await expect(deleteMessage(db, locutor, dmSeq)).resolves.toBeUndefined();
expect((await db.select().from(messages).where(eq(messages.seq, dmSeq)))[0].deletedAt).toBeNull(); // el equipo no toca privados
```

Prueba de la copia: aplicar las migraciones hasta `0019` en una base vacía, insertar un usuario y dos filas en `chat_messages`, aplicar `0020` y comprobar que `messages` las tiene con el mismo `seq`, en `GENERAL_ID`, con `author_id` del usuario cuando `client_id` es `u` + su id; y que un `postMessage` posterior recibe un `seq` mayor.

- [ ] **Step 2:** `npx vitest run tests/chat-conversations.test.ts` → FAIL.
- [ ] **Step 3:** Añadir las tablas, generar `0020` y completar el SQL a mano: crear la sala (`slug` `general`, título «General», `ON CONFLICT DO NOTHING`), copiar los mensajes con su `id` y `seq` (`ON CONFLICT DO NOTHING`) y ajustar la secuencia con `setval`. Cambiar `service.ts` a `messages`, filtrando siempre por `GENERAL_ID`.
- [ ] **Step 4:** Prueba nueva → PASS. `npm test`: solo fallan las 3 pruebas de historial ya escritas para la tarea 3.
- [ ] **Step 5:** `git commit -m "feat(chat): modelo de conversaciones"`

### Task 3: Historial permanente y mensajes de 1000 caracteres

**Files:**
- Modify: `src/modules/chat/service.ts`, `http.ts`, `src/app/api/chat/messages/route.ts`, `src/ui/chat/chat-client.ts`, `ChatPanel.tsx`
- Test: `tests/chat.test.ts`, `tests/chat-gifs.test.ts`, `tests/chat-http.test.ts`

**Interfaces:**
- Produces:
  - `listMessages(db, q: { after?: number; before?: number; clientId?: string; limit?: number }): Promise<{ messages: PublicMessage[]; last: number; hasMore: boolean }>` (`hasMore`: quedan anteriores al primero devuelto; con `after`, siempre `false`).
  - `GET /api/chat/messages?before=N` y `publicChatGet(db, { after, before, user })`.
  - Desaparecen `chatWindow`, `CHAT_RESET_HOURS`, `KEEP_DAYS`, el campo `reset` y el tipo `ChatReset`.
  - `mergeMessages` con tope por defecto 1000.

- [ ] **Step 1:** Sustituir el bloque «reinicio del chat cada 6 horas» y ajustar el límite:

```ts
it("los mensajes antiguos siguen visibles", async () => {
  await postMessage(db, { clientId: "h1", nickname: "Dia", text: "de enero" }, new Date("2026-01-10T10:00:00Z"));
  expect((await listMessages(db, {})).messages.map((m) => m.body)).toContain("de enero");
});
it("pagina hacia atrás de 50 en 50", async () => { // base limpia con 60 mensajes
  const first = await listMessages(db, {});
  expect([first.messages.length, first.hasMore]).toEqual([50, true]);
  const older = await listMessages(db, { before: first.messages[0].id });
  expect([older.messages.length, older.hasMore]).toEqual([10, false]);
});
expect(() => validateMessage({ nickname: "Ana", text: "a".repeat(1000) })).not.toThrow();
expect(() => validateMessage({ nickname: "Ana", text: "a".repeat(1001) })).toThrow(ZodError);
```

- [ ] **Step 2:** `npm test -- chat` → FAIL.
- [ ] **Step 3:** Implementar. En `ChatPanel`: quitar el aviso de reinicio, `maxLength={1000}` (también en el selector de emojis) y botón «Cargar anteriores» cuando `hasMore`, sin saltar el desplazamiento.
- [ ] **Step 4:** `npm test -- chat` → PASS.
- [ ] **Step 5:** `git commit -m "feat(chat): historial permanente"`

### Task 4: Reglas de publicación (expulsados, «solo altavoces», anuncios, insignias)

**Files:**
- Modify: `src/modules/chat/service.ts`, `http.ts`
- Test: `tests/chat-rules.test.ts`

**Interfaces:**
- Consumes: `chatPowers`, `userIdOfClient`, `chatMembers`.
- Produces:
  - `getSpeakersOnly(db): Promise<boolean>` (lee `conversations.speakersOnly` de `GENERAL_ID`) y `setSpeakersOnly(db, actor: Actor | null, value: boolean): Promise<void>` (exige `canModerate`; `ChatConfig` no cambia).
  - `postMessage` acepta `announce?: boolean`; `userId` se guarda en `messages.authorId` y el rol sale de él en el servidor, nunca de la petición.
  - `PublicMessage.kind: "message"|"request"|"announcement"` y `PublicMessage.role: "admin"|"moderator"|"speaker"|null`.
  - Errores: `chat_restricted` («Ahora solo escriben los altavoces.»), `chat_banned` («Te expulsaron del chat.»), `chat_forbidden` («No puedes publicar anuncios.»). Los tres responden 403.

- [ ] **Step 1: Prueba**

```ts
await setSpeakersOnly(db, moderador, true);
await expect(post(oyente, { text: "hola" })).rejects.toMatchObject({ code: "chat_restricted" });
expect((await post(altavoz, { text: "hola" })).role).toBe("speaker");
await post(locutor, { text: "al aire" });
const before = (await listMessages(db, {})).messages.length;
await createRequest(db, { clientId: client(oyente), nickname: "Ana", title: "Strobe" });
expect((await listMessages(db, {})).messages.length).toBe(before);
await expect(setSpeakersOnly(db, oyente, false)).rejects.toBeInstanceOf(ForbiddenError);
await setSpeakersOnly(db, moderador, false);

expect((await post(altavoz, { text: "hoy a las 8", announce: true })).kind).toBe("announcement");
await expect(post(oyente, { text: "x1", announce: true })).rejects.toMatchObject({ code: "chat_forbidden" });

await db.insert(chatMembers).values({ userId: oyente.id, bannedAt: new Date() });
await expect(post(oyente, { text: "x2" })).rejects.toMatchObject({ code: "chat_banned" });
await expect(createRequest(db, { clientId: client(oyente), nickname: "Ana", title: "Opus" })).rejects.toMatchObject({ code: "chat_banned" });
```

`client(u)` es `"u" + u.id.replace(/-/g, "")`; `post(u, extra)` llama a `postMessage` con `clientId: client(u)`, `userId: u.id` y `nickname: "Ana"`.

- [ ] **Step 2:** `npx vitest run tests/chat-rules.test.ts` → FAIL.
- [ ] **Step 3:** Implementar. `publicChatPost` pasa `announce: b.announce === true`.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** `git commit -m "feat(chat): solo altavoces, anuncios y expulsados"`

### Task 5: Moderación desde el chat

**Files:**
- Create: `src/modules/chat/moderation.ts`, `src/app/api/chat/moderate/route.ts`
- Modify: `src/modules/chat/service.ts` (`deleteMessage`, `muteClient`), `http.ts`, `src/ui/studio/DeskChat.tsx`
- Test: `tests/chat-moderation.test.ts`

**Interfaces:**
- Consumes: `chatPowers`, `userIdOfClient`, `recordAudit(db, entry)` de `@/modules/users/audit`.
- Produces:
  - `deleteMessage` y `muteClient` exigen `canModerate` (misma firma).
  - `banUser(db, actor, userId)`, `unbanUser(db, actor, userId)`, `setChatRole(db, actor, userId, role: "moderator"|"speaker"|null)`: `Promise<void>`.
  - `listSanctioned(db, actor): Promise<{ userId: string; nickname: string; banned: boolean; mutedUntil: string | null }[]>`
  - `chatModerateHandler(db, user: SessionUser | null, request: Request): Promise<Response>`. GET devuelve `listSanctioned`. POST exige `sameOrigin` y acepta `{action:"delete",messageId}`, `{action:"mute",messageId,minutes}`, `{action:"ban",messageId}`, `{action:"unban",userId}`, `{action:"unmute",userId}`, `{action:"role",messageId,role}`, `{action:"speakersOnly",value}`. El autor se resuelve desde `messageId` (`seq`).
- Reglas: nadie silencia ni expulsa a un administrador; solo un administrador silencia o expulsa a un moderador; solo `canManageRoles` nombra. Error `chat_protected` (403).
- Auditoría: `entity: "chat"`, `action`: `chat.delete`, `chat.mute`, `chat.unmute`, `chat.ban`, `chat.unban`, `chat.role`, `chat.speakers_only`.

- [ ] **Step 1: Prueba**

```ts
await expect(banUser(db, oyente, otro.id)).rejects.toBeInstanceOf(ForbiddenError);
await expect(setChatRole(db, moderador, otro.id, "speaker")).rejects.toBeInstanceOf(ForbiddenError);
await expect(banUser(db, moderador, admin.id)).rejects.toMatchObject({ code: "chat_protected" });
await expect(muteClient(db, locutor, client(admin), 10)).rejects.toMatchObject({ code: "chat_protected" });
await expect(banUser(db, moderador, moderador2.id)).rejects.toMatchObject({ code: "chat_protected" });
await banUser(db, admin, moderador2.id);
expect((await chatPowers(db, moderador2)).canModerate).toBe(false); // expulsado pierde sus poderes
await unbanUser(db, admin, moderador2.id);
await setChatRole(db, admin, otro.id, "speaker");
expect((await chatPowers(db, otro)).role).toBe("speaker");
expect((await db.select().from(auditLogs)).map((a) => a.action)).toEqual(expect.arrayContaining(["chat.ban", "chat.unban", "chat.role"]));
// HTTP: sin sesión 401; POST sin Origin propio 403; oyente 403; ningún cuerpo de respuesta contiene "clientId".
```

- [ ] **Step 2:** `npx vitest run tests/chat-moderation.test.ts` → FAIL.
- [ ] **Step 3:** Implementar; ajustar `chatPowers` para que un expulsado sea `member` sin poderes (los administradores no se expulsan). En `DeskChat`, si silenciar falla, avisar y no borrar el mensaje.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** `git commit -m "feat(chat): moderación, nombramientos y auditoría"`

### Task 6: Tiempo real en el servidor (SSE)

**Files:**
- Create: `src/modules/chat/hub.ts`, `stream.ts`, `src/app/api/chat/stream/route.ts`
- Modify: `src/modules/chat/service.ts`, `moderation.ts`
- Test: `tests/chat-stream.test.ts`

**Interfaces:**
- Produces:
  - `type HubEvent = { type: "message"; message: PublicMessage; clientId: string } | { type: "delete"; id: number } | { type: "state" } | { type: "me"; clientId: string }`
  - `publish(e: HubEvent): void`, `subscribe(fn: (e: HubEvent) => void): () => void`. El conjunto de suscriptores vive en `globalThis`, para que todas las rutas compartan uno.
  - `chatStream(db, q: { after: number | undefined; user: SessionUser | null; ip: string; signal: AbortSignal }): Promise<Response>`
  - Eventos SSE: `hello` `{ messages, hasMore, removed: number[], config, speakersOnly, viewer, me: ChatPowers & { blocked: "banned"|"muted"|null } | null }`, `message` (`PublicMessage`, con `id:` = `seq`), `delete` `{ id }`, `state` `{ config, speakersOnly }`, `me` `{ viewer, me }`.
- Cabeceras: `content-type: text/event-stream`, `cache-control: no-cache, no-transform`, `x-accel-buffering: no`. Comentario `: ping` cada 25 s. Máximo 10 conexiones por IP y 500 en total; de más → 429.
- Reconexión: la ruta usa `Last-Event-ID` y, si falta, `?after`. Se suscribe **antes** de leer la base. Con cursor, `hello` trae todo lo posterior a `cursor - 10` (en páginas de 100 hasta agotar); `removed` son los últimos 200 `seq` borrados.

- [ ] **Step 1: Prueba** (leer el cuerpo con `getReader()`; ayudante `next(): Promise<{ event, data }>`)

```ts
expect((await next()).event).toBe("hello");
await post(oyente, { text: "en vivo" });
expect(await next()).toMatchObject({ event: "message", data: { body: "en vivo", mine: false } });
await deleteMessage(db, moderador, id);
expect(await next()).toEqual({ event: "delete", data: { id } });
await setChatRole(db, admin, quienEscucha.id, "moderator");
expect(await next()).toMatchObject({ event: "me", data: { me: { canModerate: true } } });
// reconexión: 150 mensajes nuevos y 1 borrado estando desconectado
expect(hello.messages.filter((m) => m.id > cursor)).toHaveLength(150);
expect(hello.removed).toContain(deletedId);
// abort() deja el número de suscriptores como antes; la conexión 11 de una IP responde 429
```

- [ ] **Step 2:** `npx vitest run tests/chat-stream.test.ts` → FAIL.
- [ ] **Step 3:** Implementar. Publicar desde `postMessage`, la tarjeta de `createRequest` y `deleteMessage` (mensaje o borrado); desde `saveChatConfig` y `setSpeakersOnly` (`state`); desde `muteClient`, `banUser`, `unbanUser` y `setChatRole` (`me`). Con el chat apagado no se envían mensajes.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** `git commit -m "feat(chat): tiempo real por SSE"`

### Task 7: Panel conectado y controles de moderación

**Files:**
- Create: `src/ui/chat/useChatStream.ts`, `MessageMenu.tsx`
- Modify: `src/ui/chat/ChatPanel.tsx`, `chat-client.ts`, `src/app/globals.css`
- Test: `tests/chat-client.test.ts`

**Interfaces:**
- Consumes: eventos SSE de la tarea 6 y `/api/chat/moderate` de la tarea 5.
- Produces: `applyHello(current: PublicMessage[], incoming: PublicMessage[], removed: number[]): PublicMessage[]`; `useChatStream(open: boolean)` devuelve `{ config, speakersOnly, viewer, me, messages, hasMore, loadOlder, addLocal }`.

- [ ] **Step 1: Prueba**

```ts
expect(applyHello([m(1), m(2)], [m(3)], [2]).map((x) => x.id)).toEqual([1, 3]);
```

- [ ] **Step 2:** `npx vitest run tests/chat-client.test.ts` → FAIL.
- [ ] **Step 3:** Implementar. `EventSource` solo con el panel abierto; se cierra al cerrarlo. `mine` de los mensajes en vivo lo calcula el servidor por conexión. Los pedidos siguen con sondeo, solo en su pestaña.
- [ ] **Step 4:** En el panel: insignias «Admin», «Mod» y «Altavoz»; anuncios destacados (`.chat-announcement`); menú por mensaje para quien modera (borrar, silenciar 10 min / 1 h / 24 h, expulsar con confirmación); «Hacer moderador», «Hacer altavoz» y «Quitar rol» para administradores; interruptor «Solo altavoces»; lista de sancionados con «Readmitir»; casilla «Anuncio» si `canAnnounce`; aviso en lugar del campo de texto cuando está restringido o expulsado.
- [ ] **Step 5:** Pruebas → PASS. `git commit -m "feat(chat): panel en tiempo real con moderación"`

### Task 8: Más emoticones

**Files:**
- Modify: `src/ui/chat/emojis.ts`, `ChatPanel.tsx`
- Test: `tests/chat-client.test.ts`

**Interfaces:**
- Produces: `withEmoticons(text: string): string`. Solo convierte atajos separados por espacios o en los extremos.

- [ ] **Step 1: Prueba**

```ts
expect(withEmoticons(":) :( :D ;) :P :O <3")).toBe("🙂 🙁 😃 😉 😛 😮 ❤️");
expect(withEmoticons(":'( xD :| :* B)")).toBe("😢 😆 😐 😘 😎");
expect(withEmoticons("C:Downloads (ver:D) a<3b")).toBe("C:Downloads (ver:D) a<3b");
expect(EMOJI_GROUPS.length).toBeGreaterThanOrEqual(6);
```

- [ ] **Step 2:** `npx vitest run tests/chat-client.test.ts` → FAIL.
- [ ] **Step 3:** Implementar; añadir los grupos «Animales y naturaleza» y «Comida y bebida»; aplicar `withEmoticons` al mostrar (se guarda el texto original).
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** `git commit -m "feat(chat): más emoticones"`

### Task 9: Comprobación en el navegador

- [ ] **Step 1:** `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` → sin errores.
- [ ] **Step 2:** Con el servidor local y dos sesiones de prueba (administrador y oyente): el mensaje aparece en la otra sesión sin recargar; borrar, silenciar, expulsar, «solo altavoces» y anuncio funcionan; la radio sigue sonando al abrir y cerrar el chat.
- [ ] **Step 3:** Anotar en `PROGRESS.md` lo hecho y el pendiente humano: publicar en la política de privacidad que los mensajes se guardan y quién puede verlos, antes de desplegar.
- [ ] **Step 4:** `git commit -m "docs: chat de comunidad, fase 1"`
