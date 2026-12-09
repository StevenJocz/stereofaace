import { createHash, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { assertCan, type Actor } from "@/lib/rbac";
import { removeStoredMedia, storeBytesAtomically } from "@/modules/media/storage";
import { recordAudit } from "@/modules/users/audit";
import { AI_STUDIO_ROOT, MAX_ASSET_BYTES } from "./config";
import { creationMetaSchema } from "./contracts";
import { requireEnabled } from "./nodes";
import { aiAssets, aiJobs } from "./schema";
import { looksLikeMp3, parseWav } from "./wav";

const buf = async (f: File): Promise<Uint8Array> => new Uint8Array(await f.arrayBuffer());

/**
 * Guarda un audio hecho en el navegador (Editor o Jingle Studio) como un trabajo ya terminado con su WAV y su MP3.
 * Así comparte historial, descarga, aprobación y envío a AzuraCast con lo que genera el nodo. El servidor comprueba el
 * contenido real de ambos archivos; no confía en el nombre ni en el tipo declarado.
 */
export async function saveCreation(db: Db, actor: Actor | null, raw: unknown, wavFile: File, mp3File: File, root = AI_STUDIO_ROOT): Promise<{ jobId: string }> {
  requireEnabled();
  assertCan(actor, "aistudio:create");
  const meta = creationMetaSchema.parse(raw);
  if (wavFile.size > MAX_ASSET_BYTES || mp3File.size > MAX_ASSET_BYTES) throw new DomainError("creation_too_big", "El audio es demasiado grande (máximo 80 MB).");
  const wavBytes = await buf(wavFile), mp3Bytes = await buf(mp3File);
  const wav = parseWav(wavBytes);
  if (!wav) throw new DomainError("asset_bad_audio", "El archivo no es un WAV válido (PCM o float, 1–2 canales).");
  if (!looksLikeMp3(mp3Bytes)) throw new DomainError("asset_bad_audio", "El archivo no es un MP3 válido.");
  if (wav.durationSec < 0.3) throw new DomainError("asset_bad_audio", "El audio dura menos de 0,3 s.");

  const keys = { wav: randomUUID(), mp3: randomUUID() };
  await storeBytesAtomically(root, keys.wav, wavBytes);
  try {
    await storeBytesAtomically(root, keys.mp3, mp3Bytes);
    return await db.transaction(async (tx) => {
      const now = new Date();
      const [job] = await tx
        .insert(aiJobs)
        .values({ kind: "creation", status: "succeeded", provider: "browser", params: { name: meta.name, source: meta.source }, progress: 100, progressMessage: "Hecho en el navegador", startedAt: now, finishedAt: now, createdBy: actor.id })
        .returning({ id: aiJobs.id });
      const common = { jobId: job!.id, kind: "voice", variant: 0, label: meta.name, createdBy: actor.id, durationSec: wav.durationSec, lufs: meta.lufs ?? null };
      await tx.insert(aiAssets).values([
        { ...common, format: "wav", storageKey: keys.wav, mime: "audio/wav", bytes: wavBytes.byteLength, sha256: createHash("sha256").update(wavBytes).digest("hex"), sampleRate: wav.sampleRate, channels: wav.channels, bitDepth: wav.bitDepth },
        { ...common, format: "mp3", storageKey: keys.mp3, mime: "audio/mpeg", bytes: mp3Bytes.byteLength, sha256: createHash("sha256").update(mp3Bytes).digest("hex") },
      ]);
      await recordAudit(tx as unknown as Db, { userId: actor.id, action: "aistudio.creation.save", entity: "ai_job", entityId: job!.id, diff: { source: meta.source, seconds: Math.round(wav.durationSec) } });
      return { jobId: job!.id };
    });
  } catch (e) {
    await removeStoredMedia(root, keys.wav);
    await removeStoredMedia(root, keys.mp3);
    throw e;
  }
}

/** Borra una creación entera (trabajo, filas y archivos). Las generadas por el nodo se borran desde su propio historial. */
export async function deleteCreation(db: Db, actor: Actor | null, jobId: string, root = AI_STUDIO_ROOT): Promise<void> {
  requireEnabled();
  assertCan(actor, "aistudio:delete");
  const [job] = await db.select().from(aiJobs).where(eq(aiJobs.id, jobId)).limit(1);
  if (!job || job.kind !== "creation") throw new DomainError("job_not_found", "La creación no existe.");
  const assets = await db.select().from(aiAssets).where(eq(aiAssets.jobId, jobId));
  await db.delete(aiJobs).where(eq(aiJobs.id, jobId)); // cascada a los audios
  for (const a of assets) await removeStoredMedia(root, a.storageKey);
  await recordAudit(db, { userId: actor.id, action: "aistudio.creation.delete", entity: "ai_job", entityId: jobId });
}
