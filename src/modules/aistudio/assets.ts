import { createHash, randomUUID } from "node:crypto";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { assertCan, type Actor } from "@/lib/rbac";
import { readStoredMedia, removeStoredMedia, storeBytesAtomically } from "@/modules/media/storage";
import { recordAudit } from "@/modules/users/audit";
import { AI_STUDIO_ROOT, MAX_REFERENCE_BYTES } from "./config";
import { validateAudioUpload } from "@/modules/studio/audio-validation";
import { assetQuerySchema, styleReferenceSchema } from "./contracts";
import { requireEnabled } from "./nodes";
import { aiAssets, aiJobs, aiVoices } from "./schema";
import { looksLikeMp3, parseWav } from "./wav";

/** Guarda un audio generado por el nodo. Valida el contenido real (no el nombre ni el tipo declarado). */
export async function storeNodeAsset(db: Db, nodeId: string, jobId: string, rawQuery: unknown, bytes: Uint8Array, root = AI_STUDIO_ROOT): Promise<{ id: string }> {
  const q = assetQuerySchema.parse(rawQuery);
  const [job] = await db.select().from(aiJobs).where(eq(aiJobs.id, jobId)).limit(1);
  if (!job || job.nodeId !== nodeId || job.status !== "running") throw new DomainError("job_not_yours", "Este trabajo no está en ejecución en este nodo.");
  if (job.cancelRequested) throw new DomainError("job_cancelled", "El trabajo fue cancelado.");

  let meta: { sampleRate: number | null; channels: number | null; bitDepth: number | null; durationSec: number | null; mime: string };
  if (q.format === "wav") {
    const wav = parseWav(bytes);
    if (!wav) throw new DomainError("asset_bad_audio", "El archivo no es un WAV válido (PCM o float, 1–2 canales).");
    meta = { sampleRate: wav.sampleRate, channels: wav.channels, bitDepth: wav.bitDepth, durationSec: wav.durationSec, mime: "audio/wav" };
  } else {
    if (!looksLikeMp3(bytes)) throw new DomainError("asset_bad_audio", "El archivo no es un MP3 válido.");
    meta = { sampleRate: null, channels: null, bitDepth: null, durationSec: q.durationSec ?? null, mime: "audio/mpeg" };
  }

  const storageKey = randomUUID();
  await storeBytesAtomically(root, storageKey, bytes);
  try {
    return await db.transaction(async (tx) => {
      // Un reintento reemplaza la variante anterior en vez de duplicarla.
      const previous = await tx
        .select()
        .from(aiAssets)
        .where(and(eq(aiAssets.jobId, jobId), eq(aiAssets.variant, q.variant), eq(aiAssets.format, q.format)));
      for (const p of previous) {
        await tx.delete(aiAssets).where(eq(aiAssets.id, p.id));
        await removeStoredMedia(root, p.storageKey).catch(() => undefined);
      }
      const [row] = await tx
        .insert(aiAssets)
        .values({
          jobId,
          kind: "voice",
          variant: q.variant,
          format: q.format,
          storageKey,
          mime: meta.mime,
          bytes: bytes.byteLength,
          sha256: createHash("sha256").update(bytes).digest("hex"),
          durationSec: meta.durationSec,
          sampleRate: meta.sampleRate,
          channels: meta.channels,
          bitDepth: meta.bitDepth,
          lufs: q.lufs ?? null,
          truePeakDb: q.truePeakDb ?? null,
          seed: q.seed ?? null,
        })
        .returning({ id: aiAssets.id });
      return row!;
    });
  } catch (error) {
    await removeStoredMedia(root, storageKey).catch(() => undefined);
    throw error;
  }
}

export type AssetFile = { bytes: Buffer; mime: string; format: string; id: string; jobId: string | null };

/** Audio para el administrador (reproducir o descargar). Las muestras de referencia no se sirven al navegador. */
export async function readAssetForAdmin(db: Db, actor: Actor | null, id: string, root = AI_STUDIO_ROOT): Promise<AssetFile> {
  requireEnabled();
  assertCan(actor, "aistudio:read");
  const [row] = await db.select().from(aiAssets).where(and(eq(aiAssets.id, id), isNull(aiAssets.deletedAt), eq(aiAssets.kind, "voice"))).limit(1);
  const bytes = row ? await readStoredMedia(root, row.storageKey) : null;
  if (!row || !bytes) throw new DomainError("asset_not_found", "El audio no existe.");
  return { bytes, mime: row.mime, format: row.format, id: row.id, jobId: row.jobId };
}

/** Muestra de referencia o audio de estilo para el nodo: solo si la reclama un trabajo suyo en ejecución que la usa. */
export async function readReferenceForNode(db: Db, nodeId: string, assetId: string, root = AI_STUDIO_ROOT): Promise<AssetFile> {
  const [asset] = await db.select().from(aiAssets).where(and(eq(aiAssets.id, assetId), inArray(aiAssets.kind, ["voice_ref", "style_ref"]), isNull(aiAssets.deletedAt))).limit(1);
  if (!asset) throw new DomainError("asset_not_found", "La muestra no existe.");
  const [voice] = await db.select({ id: aiVoices.id }).from(aiVoices).where(eq(aiVoices.referenceAssetId, assetId)).limit(1);
  const running = await db.select({ params: aiJobs.params }).from(aiJobs).where(and(eq(aiJobs.nodeId, nodeId), eq(aiJobs.status, "running")));
  const allowed = running.some((j) => {
    const p = j.params as { voiceId?: string; styleRefAssetId?: string };
    return (asset.kind === "voice_ref" && !!voice && p.voiceId === voice.id) || (asset.kind === "style_ref" && p.styleRefAssetId === assetId);
  });
  if (!allowed) throw new DomainError("asset_forbidden", "Este nodo no tiene un trabajo que use esa muestra.");
  const bytes = await readStoredMedia(root, asset.storageKey);
  if (!bytes) throw new DomainError("asset_not_found", "La muestra no existe.");
  return { bytes, mime: asset.mime, format: asset.format, id: asset.id, jobId: null };
}

// ------------------------------------------------------------ audio de referencia de estilo (jingle de ejemplo)

export type StyleReferenceView = { id: string; name: string; format: string; bytes: number; createdAt: string };
const styleView = (r: typeof aiAssets.$inferSelect): StyleReferenceView => ({ id: r.id, name: r.label, format: r.format, bytes: r.bytes, createdAt: r.createdAt.toISOString() });

/** Sube un MP3/WAV de ejemplo (p. ej. un jingle que se parece a lo que se quiere). Privado: nunca se publica ni se sirve al navegador. */
export async function createStyleReference(db: Db, actor: Actor | null, raw: unknown, file: File, root = AI_STUDIO_ROOT): Promise<StyleReferenceView> {
  requireEnabled();
  assertCan(actor, "aistudio:create");
  const meta = styleReferenceSchema.parse(raw);
  const valid = await validateAudioUpload(file, MAX_REFERENCE_BYTES);
  if (!valid.ok) throw new DomainError("reference_bad_audio", valid.message);
  const storageKey = randomUUID();
  await storeBytesAtomically(root, storageKey, valid.bytes);
  try {
    const [row] = await db
      .insert(aiAssets)
      .values({ kind: "style_ref", format: valid.extension, storageKey, mime: valid.mime, bytes: valid.bytes.byteLength, sha256: createHash("sha256").update(valid.bytes).digest("hex"), label: meta.name, createdBy: actor.id })
      .returning();
    await recordAudit(db, { userId: actor.id, action: "aistudio.style_ref.create", entity: "ai_asset", entityId: row!.id, diff: { name: meta.name, bytes: valid.bytes.byteLength } });
    return styleView(row!);
  } catch (e) {
    await removeStoredMedia(root, storageKey);
    throw e;
  }
}

export async function listStyleReferences(db: Db, actor: Actor | null): Promise<StyleReferenceView[]> {
  requireEnabled();
  assertCan(actor, "aistudio:read");
  const rows = await db.select().from(aiAssets).where(and(eq(aiAssets.kind, "style_ref"), isNull(aiAssets.deletedAt))).orderBy(desc(aiAssets.createdAt)).limit(50);
  return rows.map(styleView);
}

export async function deleteStyleReference(db: Db, actor: Actor | null, id: string, root = AI_STUDIO_ROOT): Promise<void> {
  requireEnabled();
  assertCan(actor, "aistudio:delete");
  const [row] = await db.select().from(aiAssets).where(and(eq(aiAssets.id, id), eq(aiAssets.kind, "style_ref"))).limit(1);
  if (!row) throw new DomainError("asset_not_found", "El audio de referencia no existe.");
  await db.delete(aiAssets).where(eq(aiAssets.id, id));
  await removeStoredMedia(root, row.storageKey);
  await recordAudit(db, { userId: actor.id, action: "aistudio.style_ref.delete", entity: "ai_asset", entityId: id });
}

export async function deleteAsset(db: Db, actor: Actor | null, id: string, root = AI_STUDIO_ROOT): Promise<void> {
  requireEnabled();
  assertCan(actor, "aistudio:delete");
  const [row] = await db.select().from(aiAssets).where(and(eq(aiAssets.id, id), eq(aiAssets.kind, "voice"))).limit(1);
  if (!row) throw new DomainError("asset_not_found", "El audio no existe.");
  await db.delete(aiAssets).where(eq(aiAssets.id, id));
  await removeStoredMedia(root, row.storageKey);
  await recordAudit(db, { userId: actor.id, action: "aistudio.asset.delete", entity: "ai_asset", entityId: id });
}

/** Rango HTTP (`bytes=a-b`) sobre un buffer; null si no es válido. */
export function parseRange(header: string | null, size: number): { start: number; end: number } | null {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === "" && m[2] === "")) return null;
  let start: number;
  let end: number;
  if (m[1] === "") {
    const suffix = Number(m[2]);
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (!(start <= end) || start >= size) return null;
  return { start, end };
}
