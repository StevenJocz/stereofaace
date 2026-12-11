import { bigserial, boolean, index, integer, pgTable, primaryKey, serial, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { pk, timestamps } from "@/lib/db/columns";
import { users } from "@/modules/users/schema";

/** Una conversación: sala pública, grupo o privado. En la etapa 1 solo existe la sala General. */
export const conversations = pgTable("conversations", {
  id: pk(),
  slug: text("slug").unique(),
  /** room | group | direct */
  kind: text("kind").notNull().default("room"),
  title: text("title").notNull(),
  speakersOnly: boolean("speakers_only").notNull().default(false),
  /** Datos de sala: «frecuencia» que la identifica, descripción y reglas. */
  frequency: text("frequency"),
  description: text("description"),
  rules: text("rules"),
  /** Si los visitantes sin cuenta pueden leerla. */
  publicRead: boolean("public_read").notNull().default(true),
  position: integer("position").notNull().default(0),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  ...timestamps,
});

/** Mensajes de todas las conversaciones. Se leen siempre filtrando por conversación. `seq` es el cursor de los clientes. */
export const messages = pgTable(
  "messages",
  {
    id: pk(),
    seq: bigserial("seq", { mode: "number" }).notNull().unique(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").references(() => users.id, { onDelete: "set null" }),
    /** Identificador con el que se silencia («u» + id de la cuenta). */
    clientId: text("client_id").notNull(),
    /** Nombre al momento de escribir. */
    nickname: text("nickname").notNull(),
    verified: boolean("verified").notNull().default(false),
    /** Insignia al momento de escribir: admin, moderator o speaker. */
    authorRole: text("author_role"),
    /** message | request | announcement */
    kind: text("kind").notNull().default("message"),
    body: text("body"),
    artist: text("artist"),
    note: text("note"),
    gif: text("gif"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("messages_conversation_seq_idx").on(t.conversationId, t.seq)],
);

/** Tabla anterior del chat: se conserva (sus filas se copiaron a `messages`) y ya no se escribe. */
/** Mensajes del chat público de la radio. `seq` es el cursor que usan los clientes para pedir solo lo nuevo. */
export const chatMessages = pgTable(
  "chat_messages",
  {
    id: pk(),
    seq: bigserial("seq", { mode: "number" }).notNull().unique(),
    /** Identificador anónimo del navegador (no es un dato personal); sirve para silenciar y para marcar «mis mensajes». */
    clientId: text("client_id").notNull(),
    nickname: text("nickname").notNull(),
    /** Chulo de verificado de quien escribió (copia del momento del mensaje). */
    verified: boolean("verified").notNull().default(false),
    body: text("body"),
    /** message = mensaje normal; request = tarjeta de pedido de canción (body = título, artist = artista). */
    kind: text("kind").notNull().default("message"),
    artist: text("artist"),
    /** Comentario corto del pedido (solo en las tarjetas de pedido). */
    note: text("note"),
    /** Clave de un GIF de la bandeja predefinida. */
    gif: text("gif"),
    /** Cuenta que lo escribió (nulo en mensajes anteriores a la comunidad). */
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    /** Insignia en el chat al momento de escribir: admin, moderator o speaker. */
    authorRole: text("author_role"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("chat_messages_created_idx").on(t.createdAt)],
);

/** Personas silenciadas por el equipo (por navegador) hasta cierta fecha. */
export const chatMutes = pgTable("chat_mutes", {
  clientId: text("client_id").primaryKey(),
  until: timestamp("until", { withTimezone: true }).notNull(),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Pedidos de canciones de la audiencia que ve el DJ en el estudio. */
export const songRequests = pgTable(
  "song_requests",
  {
    id: pk(),
    clientId: text("client_id").notNull(),
    nickname: text("nickname").notNull(),
    title: text("title").notNull(),
    artist: text("artist"),
    /** Comentario corto de quien pide («para mi novia», «dedicada a…»). */
    note: text("note"),
    /** pending = esperando al DJ; played = ya sonó; rejected = descartado. */
    status: text("status").notNull().default("pending"),
    handledBy: uuid("handled_by").references(() => users.id, { onDelete: "set null" }),
    handledAt: timestamp("handled_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index("song_requests_status_idx").on(t.status, t.createdAt)],
);

/** Nombramientos y expulsiones del chat. No cambian el rol de la cuenta. */
export const chatMembers = pgTable("chat_members", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  /** moderator | speaker | nulo */
  role: text("role"),
  bannedAt: timestamp("banned_at", { withTimezone: true }),
  bannedBy: uuid("banned_by").references(() => users.id, { onDelete: "set null" }),
  ...timestamps,
});

/** Equipo y sanciones de cada sala. Los roles de una sala no dan nada en las demás. */
export const roomMembers = pgTable(
  "room_members",
  {
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** boss | moderator | speaker | nulo */
    role: text("role"),
    mutedUntil: timestamp("muted_until", { withTimezone: true }),
    bannedAt: timestamp("banned_at", { withTimezone: true }),
    bannedBy: uuid("banned_by").references(() => users.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.conversationId, t.userId] })],
);

/** Bloqueos entre personas. `id` propio para poder desbloquear sin exponer ids de cuenta. */
export const userBlocks = pgTable(
  "user_blocks",
  {
    id: serial("id").primaryKey(),
    blockerId: uuid("blocker_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    blockedId: uuid("blocked_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("user_blocks_pair_idx").on(t.blockerId, t.blockedId)],
);

export const messageReports = pgTable(
  "message_reports",
  {
    id: pk(),
    messageId: uuid("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    reporterId: uuid("reporter_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    reason: text("reason").notNull(),
    detail: text("detail"),
    /** open | closed */
    status: text("status").notNull().default("open"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("message_reports_once_idx").on(t.messageId, t.reporterId), index("message_reports_status_idx").on(t.status, t.createdAt)],
);

/** Historias de una sala: imagen o texto que vence a las 24 horas. */
export const roomStories = pgTable(
  "room_stories",
  {
    id: pk(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    authorId: uuid("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Rango con el que se publicó. */
    authorRole: text("author_role").notNull(),
    storageKey: uuid("storage_key"),
    mime: text("mime"),
    text: text("text"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("room_stories_room_idx").on(t.conversationId, t.expiresAt)],
);
