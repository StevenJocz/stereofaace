import { createHash, randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { assertCan, type Actor } from "@/lib/rbac";
import { readStoredMedia, removeStoredMedia, storeBytesAtomically } from "@/modules/media/storage";
import { recordAudit } from "@/modules/users/audit";
import { AI_STUDIO_ROOT } from "./config";
import { assetQuerySchema } from "./contracts";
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

/** Muestra de referencia para el nodo: solo si la reclama un trabajo suyo en ejecución con esa voz. */
export async function readReferenceForNode(db: Db, nodeId: string, assetId: string, root = AI_STUDIO_ROOT): Promise<AssetFile> {
  const [asset] = await db.select().from(aiAssets).where(and(eq(aiAssets.id, assetId), eq(aiAssets.kind, "voice_ref"))).limit(1);
  if (!asset) throw new DomainError("asset_not_found", "La muestra no existe.");
  const [voice] = await db.select({ id: aiVoices.id }).from(aiVoices).where(eq(aiVoices.referenceAssetId, assetId)).limit(1);
  const running = await db.select({ params: aiJobs.params }).from(aiJobs).where(and(eq(aiJobs.nodeId, nodeId), eq(aiJobs.status, "running")));
  const allowed = !!voice && running.some((j) => (j.params as { voiceId?: string }).voiceId === voice.id);
  if (!allowed) throw new DomainError("asset_forbidden", "Este nodo no tiene un trabajo que use esa muestra.");
  const bytes = await readStoredMedia(root, asset.storageKey);
  if (!bytes) throw new DomainError("asset_not_found", "La muestra no existe.");
  return { bytes, mime: asset.mime, format: asset.format, id: asset.id, jobId: null };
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
