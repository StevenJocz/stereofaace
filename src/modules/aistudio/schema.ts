import { bigint, boolean, index, integer, jsonb, pgTable, real, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { pk, timestamps } from "@/lib/db/columns";
import { users } from "@/modules/users/schema";

/** Tipos de trabajo que sabe ejecutar el nodo. Las fases siguientes añaden más (jingle, music, sfx, stems…). */
export const JOB_KINDS = ["tts", "creation"] as const; // «creation» = audio hecho en el navegador (Editor/Jingle Studio); nace terminado y el nodo nunca lo reclama
export type JobKind = (typeof JOB_KINDS)[number];

export const JOB_STATUSES = ["queued", "running", "succeeded", "failed", "cancelled"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

/**
 * Nodo de procesamiento: el PC con GPU. Se conecta SALIENTE hacia el servidor con un token; el servidor nunca abre
 * una conexión hacia él. Del token solo se guarda el hash.
 */
export const aiNodes = pgTable(
  "ai_nodes",
  {
    id: pk(),
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    tokenPrefix: text("token_prefix").notNull(),
    /** Última telemetría validada (GPU, RAM, disco, modelos, proveedores). */
    status: jsonb("status").$type<NodeStatus>(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index("ai_nodes_seen_idx").on(t.lastSeenAt)],
);

export type NodeProviderStatus = {
  id: string;
  kind: string;
  available: boolean;
  /** Por qué no está disponible (dependencia ausente, pesos sin descargar, VRAM insuficiente…). */
  reason?: string;
  vramMb?: number;
};

export type NodeStatus = {
  version: string;
  platform?: string;
  gpu: { name: string; vramTotalMb: number; vramFreeMb: number; tempC?: number; utilPct?: number } | null;
  cpuPct?: number;
  ramTotalMb?: number;
  ramFreeMb?: number;
  diskFreeGb?: number;
  loadedProvider: string | null;
  activeJobId: string | null;
  providers: NodeProviderStatus[];
};

/** Voces de la biblioteca: integradas en un proveedor o a partir de una muestra de referencia con consentimiento. */
export const aiVoices = pgTable(
  "ai_voices",
  {
    id: pk(),
    name: text("name").notNull(),
    /** `builtin` = voz propia del proveedor; `reference` = muestra del propietario (con consentimiento registrado). */
    source: text("source").notNull().default("builtin"),
    provider: text("provider").notNull(),
    /** Identificador de la voz dentro del proveedor (p. ej. `em_alex` en Kokoro). Vacío si usa muestra. */
    providerVoice: text("provider_voice").notNull().default(""),
    gender: text("gender").notNull().default("neutral"),
    language: text("language").notNull().default("es"),
    accent: text("accent").notNull().default(""),
    description: text("description").notNull().default(""),
    favorite: boolean("favorite").notNull().default(false),
    /** Ajustes por defecto de esta voz (velocidad, expresividad…) para mantener la coherencia entre generaciones. */
    defaults: jsonb("defaults").$type<Record<string, number>>().notNull().default({}),
    referenceAssetId: uuid("reference_asset_id"),
    consentHolder: text("consent_holder"),
    consentStatement: text("consent_statement"),
    consentAt: timestamp("consent_at", { withTimezone: true }),
    consentBy: uuid("consent_by").references(() => users.id, { onDelete: "set null" }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...timestamps,
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("ai_voices_builtin_uq").on(t.provider, t.providerVoice, t.source), index("ai_voices_fav_idx").on(t.favorite)],
);

/** Cola de trabajos. El nodo reclama con arrendamiento (lease): si desaparece, el trabajo vuelve a la cola. */
export const aiJobs = pgTable(
  "ai_jobs",
  {
    id: pk(),
    kind: text("kind").notNull(),
    status: text("status").notNull().default("queued"),
    /** Parámetros ya validados con Zod al crear el trabajo (contrato en `contracts.ts`). */
    params: jsonb("params").$type<Record<string, unknown>>().notNull(),
    /** Proveedor que debe ejecutarlo (deriva de la voz). Permite preferir el modelo ya cargado. */
    provider: text("provider").notNull(),
    progress: integer("progress").notNull().default(0),
    progressMessage: text("progress_message").notNull().default(""),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(3),
    notBefore: timestamp("not_before", { withTimezone: true }).notNull().defaultNow(),
    nodeId: uuid("node_id").references(() => aiNodes.id, { onDelete: "set null" }),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    cancelRequested: boolean("cancel_requested").notNull().default(false),
    /** Métricas reales del nodo: tiempos, VRAM pico, RTF, modelo y versión. */
    metrics: jsonb("metrics").$type<Record<string, unknown>>(),
    error: text("error"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index("ai_jobs_queue_idx").on(t.status, t.notBefore), index("ai_jobs_created_idx").on(t.createdAt)],
);

/** Archivos generados. Privados: solo se sirven a un administrador autenticado. Nunca se publican solos. */
export const aiAssets = pgTable(
  "ai_assets",
  {
    id: pk(),
    jobId: uuid("job_id").references(() => aiJobs.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // voice | voice_ref | style_ref
    /** Índice de la variante dentro del trabajo (una locución pedida varias veces). */
    variant: integer("variant").notNull().default(0),
    format: text("format").notNull(), // wav | mp3
    storageKey: text("storage_key").notNull().unique(),
    mime: text("mime").notNull(),
    bytes: bigint("bytes", { mode: "number" }).notNull(),
    sha256: text("sha256").notNull(),
    durationSec: real("duration_sec"),
    sampleRate: integer("sample_rate"),
    channels: integer("channels"),
    bitDepth: integer("bit_depth"),
    /** Medición en el nodo (LUFS integrado y true peak). */
    lufs: real("lufs"),
    truePeakDb: real("true_peak_db"),
    seed: bigint("seed", { mode: "number" }),
    label: text("label").notNull().default(""),
    approved: boolean("approved").notNull().default(false),
    /** Al aprobar: jingle | comercial | locucion | otro. Decide la subcarpeta del destino. */
    category: text("category"),
    /** Envío del audio aprobado al destino configurado: pending | done | failed (null = no se intentó). */
    exportStatus: text("export_status"),
    exportPath: text("export_path"),
    exportedAt: timestamp("exported_at", { withTimezone: true }),
    exportError: text("export_error"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [index("ai_assets_job_idx").on(t.jobId), index("ai_assets_created_idx").on(t.createdAt)],
);

/** Perfil de marca: las preferencias de sonido de una emisora o cliente (voz, estilo, nivel, frase tipo). */
export const aiBrands = pgTable(
  "ai_brands",
  {
    id: pk(),
    name: text("name").notNull(),
    slogan: text("slogan").notNull().default(""),
    /** Guía de tono en palabras: cómo suena la marca y qué evitar. */
    guide: text("guide").notNull().default(""),
    voiceId: uuid("voice_id").references(() => aiVoices.id, { onDelete: "set null" }),
    language: text("language").notNull().default("es-CO"),
    stylePrompt: text("style_prompt").notNull().default(""),
    speed: real("speed").notNull().default(1),
    targetLufs: real("target_lufs").notNull().default(-16),
    sampleText: text("sample_text").notNull().default(""),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [uniqueIndex("ai_brands_name_uq").on(t.name)],
);
