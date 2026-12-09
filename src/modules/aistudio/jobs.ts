import { and, asc, count, desc, eq, inArray, isNull, lt, lte, sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { assertCan, type Actor } from "@/lib/rbac";
import { recordAudit } from "@/modules/users/audit";
import { JOB_LEASE_SEC } from "./config";
import {
  MAX_ACTIVE_JOBS,
  claimBodySchema,
  completeBodySchema,
  failBodySchema,
  progressBodySchema,
  ttsParamsSchema,
  type ClaimedJob,
} from "./contracts";
import { requireEnabled } from "./nodes";
import { aiAssets, aiJobs, aiVoices, type JobStatus } from "./schema";

const ACTIVE: JobStatus[] = ["queued", "running"];
/** Espera antes de reintentar: 15 s, 30 s, 60 s… */
export const backoffMs = (attempt: number) => 15_000 * 2 ** Math.max(0, attempt - 1);

export type AssetView = {
  id: string;
  variant: number;
  format: string;
  durationSec: number | null;
  sampleRate: number | null;
  channels: number | null;
  bitDepth: number | null;
  bytes: number;
  lufs: number | null;
  truePeakDb: number | null;
  seed: number | null;
  approved: boolean;
  category: string | null;
  exportStatus: string | null;
  exportPath: string | null;
  exportError: string | null;
};

export type JobView = {
  id: string;
  kind: string;
  status: JobStatus;
  provider: string;
  progress: number;
  progressMessage: string;
  attempts: number;
  maxAttempts: number;
  cancelRequested: boolean;
  error: string | null;
  metrics: Record<string, unknown> | null;
  params: Record<string, unknown>;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  assets: AssetView[];
};

const jobView = (r: typeof aiJobs.$inferSelect, assets: (typeof aiAssets.$inferSelect)[]): JobView => ({
  id: r.id,
  kind: r.kind,
  status: r.status as JobStatus,
  provider: r.provider,
  progress: r.progress,
  progressMessage: r.progressMessage,
  attempts: r.attempts,
  maxAttempts: r.maxAttempts,
  cancelRequested: r.cancelRequested,
  error: r.error,
  metrics: r.metrics,
  params: r.params,
  createdAt: r.createdAt,
  startedAt: r.startedAt,
  finishedAt: r.finishedAt,
  assets: assets
    .filter((a) => a.jobId === r.id)
    .sort((a, b) => a.variant - b.variant || a.format.localeCompare(b.format))
    .map((a) => ({
      id: a.id,
      variant: a.variant,
      format: a.format,
      durationSec: a.durationSec,
      sampleRate: a.sampleRate,
      channels: a.channels,
      bitDepth: a.bitDepth,
      bytes: a.bytes,
      lufs: a.lufs,
      truePeakDb: a.truePeakDb,
      seed: a.seed,
      approved: a.approved,
      category: a.category,
      exportStatus: a.exportStatus,
      exportPath: a.exportPath,
      exportError: a.exportError,
    })),
});

// ------------------------------------------------------------------ lado administrador

export async function createTtsJob(db: Db, actor: Actor | null, raw: unknown): Promise<JobView> {
  requireEnabled();
  assertCan(actor, "aistudio:create");
  const params = ttsParamsSchema.parse(raw);
  const [voice] = await db.select().from(aiVoices).where(and(eq(aiVoices.id, params.voiceId), isNull(aiVoices.deletedAt))).limit(1);
  if (!voice) throw new DomainError("voice_not_found", "La voz elegida no existe.");
  if (voice.source === "reference" && !voice.consentAt) throw new DomainError("voice_no_consent", "La voz no tiene consentimiento registrado.");

  if (params.styleRefAssetId) {
    const [ref] = await db.select({ id: aiAssets.id }).from(aiAssets).where(and(eq(aiAssets.id, params.styleRefAssetId), eq(aiAssets.kind, "style_ref"), isNull(aiAssets.deletedAt))).limit(1);
    if (!ref) throw new DomainError("style_ref_not_found", "El audio de referencia ya no existe.");
  }

  const [{ n: active } = { n: 0 }] = await db.select({ n: count() }).from(aiJobs).where(inArray(aiJobs.status, ACTIVE));
  if (active >= MAX_ACTIVE_JOBS) throw new DomainError("queue_full", `Hay ${active} trabajos pendientes. Espera a que avance la cola o cancela alguno.`);

  const [row] = await db.insert(aiJobs).values({ kind: "tts", provider: voice.provider, params, createdBy: actor.id }).returning();
  await recordAudit(db, {
    userId: actor.id,
    action: "aistudio.job.create",
    entity: "ai_job",
    entityId: row!.id,
    diff: { kind: "tts", provider: voice.provider, chars: params.text.length, variations: params.variations },
  });
  return jobView(row!, []);
}

export async function listJobs(db: Db, actor: Actor | null, limit = 30, kind?: string): Promise<JobView[]> {
  requireEnabled();
  assertCan(actor, "aistudio:read");
  const rows = await db.select().from(aiJobs).where(kind ? eq(aiJobs.kind, kind) : undefined).orderBy(desc(aiJobs.createdAt)).limit(Math.min(Math.max(limit, 1), 100));
  if (rows.length === 0) return [];
  const assets = await db
    .select()
    .from(aiAssets)
    .where(and(inArray(aiAssets.jobId, rows.map((r) => r.id)), isNull(aiAssets.deletedAt)));
  return rows.map((r) => jobView(r, assets));
}

export async function getJob(db: Db, actor: Actor | null, id: string): Promise<JobView> {
  requireEnabled();
  assertCan(actor, "aistudio:read");
  const [row] = await db.select().from(aiJobs).where(eq(aiJobs.id, id)).limit(1);
  if (!row) throw new DomainError("job_not_found", "El trabajo no existe.");
  const assets = await db.select().from(aiAssets).where(and(eq(aiAssets.jobId, id), isNull(aiAssets.deletedAt)));
  return jobView(row, assets);
}

/** Cancela un trabajo: en cola, al instante; en ejecución, se marca y el nodo lo detiene en su próximo aviso. */
export async function cancelJob(db: Db, actor: Actor | null, id: string): Promise<JobView> {
  requireEnabled();
  assertCan(actor, "aistudio:update");
  const now = new Date();
  const [queued] = await db
    .update(aiJobs)
    .set({ status: "cancelled", cancelRequested: true, finishedAt: now, progressMessage: "Cancelado" })
    .where(and(eq(aiJobs.id, id), eq(aiJobs.status, "queued")))
    .returning();
  if (!queued) {
    const [running] = await db
      .update(aiJobs)
      .set({ cancelRequested: true, progressMessage: "Cancelando…" })
      .where(and(eq(aiJobs.id, id), eq(aiJobs.status, "running")))
      .returning();
    if (!running) {
      const [exists] = await db.select({ id: aiJobs.id }).from(aiJobs).where(eq(aiJobs.id, id)).limit(1);
      throw new DomainError(exists ? "job_finished" : "job_not_found", exists ? "El trabajo ya terminó." : "El trabajo no existe.");
    }
  }
  await recordAudit(db, { userId: actor.id, action: "aistudio.job.cancel", entity: "ai_job", entityId: id });
  return getJob(db, actor, id);
}

// ------------------------------------------------------------------ lado nodo

/**
 * Devuelve a la cola (o cierra) los trabajos cuyo arrendamiento venció: el nodo se apagó, se cayó o perdió la red.
 * Se llama en cada reclamo y latido, así que no hace falta ningún proceso aparte.
 */
export async function recoverStaleJobs(db: Db, now = new Date()): Promise<number> {
  const stale = await db
    .select()
    .from(aiJobs)
    .where(and(eq(aiJobs.status, "running"), lt(aiJobs.leaseExpiresAt, now)));
  for (const job of stale) {
    if (job.cancelRequested) {
      await db.update(aiJobs).set({ status: "cancelled", finishedAt: now, leaseExpiresAt: null, progressMessage: "Cancelado" }).where(eq(aiJobs.id, job.id));
    } else if (job.attempts >= job.maxAttempts) {
      await db
        .update(aiJobs)
        .set({ status: "failed", finishedAt: now, leaseExpiresAt: null, error: "El nodo dejó de responder y se agotaron los reintentos." })
        .where(eq(aiJobs.id, job.id));
    } else {
      await db
        .update(aiJobs)
        .set({
          status: "queued",
          nodeId: null,
          leaseExpiresAt: null,
          progress: 0,
          progressMessage: "Reintentando: el nodo dejó de responder",
          notBefore: new Date(now.getTime() + backoffMs(job.attempts)),
        })
        .where(eq(aiJobs.id, job.id));
    }
  }
  return stale.length;
}

/** El nodo reclama el siguiente trabajo que puede ejecutar; prefiere el del modelo que ya tiene cargado. */
export async function claimJob(db: Db, nodeId: string, raw: unknown, now = new Date()): Promise<ClaimedJob | null> {
  const body = claimBodySchema.parse(raw);
  await recoverStaleJobs(db, now);
  return db.transaction(async (tx) => {
    const loaded = body.loadedProvider ?? "";
    const [candidate] = await tx
      .select()
      .from(aiJobs)
      .where(and(eq(aiJobs.status, "queued"), lte(aiJobs.notBefore, now), inArray(aiJobs.provider, body.providers)))
      .orderBy(sql`case when ${aiJobs.provider} = ${loaded} then 0 else 1 end`, asc(aiJobs.createdAt))
      .limit(1)
      .for("update", { skipLocked: true });
    if (!candidate) return null;

    const params = ttsParamsSchema.parse(candidate.params);
    const [voice] = await tx.select().from(aiVoices).where(eq(aiVoices.id, params.voiceId)).limit(1);
    let ref: { id: string; sha256: string } | null = null;
    if (voice?.referenceAssetId) {
      const [asset] = await tx.select({ id: aiAssets.id, sha256: aiAssets.sha256 }).from(aiAssets).where(eq(aiAssets.id, voice.referenceAssetId)).limit(1);
      ref = asset ?? null;
    }
    let styleRef: { assetId: string; sha256: string } | null = null;
    if (params.styleRefAssetId) {
      const [asset] = await tx
        .select({ id: aiAssets.id, sha256: aiAssets.sha256 })
        .from(aiAssets)
        .where(and(eq(aiAssets.id, params.styleRefAssetId), eq(aiAssets.kind, "style_ref"), isNull(aiAssets.deletedAt)))
        .limit(1);
      styleRef = asset ? { assetId: asset.id, sha256: asset.sha256 } : null; // si la borraron, se genera sin ella
    }
    if (!voice || (voice.source === "reference" && !ref)) {
      await tx
        .update(aiJobs)
        .set({ status: "failed", finishedAt: now, error: "La voz del trabajo ya no existe." })
        .where(eq(aiJobs.id, candidate.id));
      return null;
    }
    await tx
      .update(aiJobs)
      .set({
        status: "running",
        nodeId,
        attempts: candidate.attempts + 1,
        startedAt: candidate.startedAt ?? now,
        leaseExpiresAt: new Date(now.getTime() + JOB_LEASE_SEC * 1000),
        progress: 0,
        progressMessage: "Asignado al nodo",
        error: null,
      })
      .where(eq(aiJobs.id, candidate.id));
    return {
      id: candidate.id,
      kind: "tts" as const,
      provider: candidate.provider,
      attempt: candidate.attempts + 1,
      params,
      voice: {
        id: voice.id,
        provider: voice.provider,
        providerVoice: voice.providerVoice,
        referenceAssetId: ref?.id ?? null,
        referenceSha256: ref?.sha256 ?? null,
        defaults: voice.defaults,
      },
      styleRef,
      leaseSeconds: JOB_LEASE_SEC,
    };
  });
}

async function ownedRunningJob(db: Db, nodeId: string, jobId: string) {
  const [job] = await db.select().from(aiJobs).where(eq(aiJobs.id, jobId)).limit(1);
  if (!job || job.nodeId !== nodeId) throw new DomainError("job_not_yours", "Este trabajo no está asignado a este nodo.");
  return job;
}

/** Progreso del nodo: renueva el arrendamiento y responde si hay que cancelar. */
export async function reportProgress(db: Db, nodeId: string, jobId: string, raw: unknown, now = new Date()): Promise<{ cancel: boolean }> {
  const body = progressBodySchema.parse(raw);
  const job = await ownedRunningJob(db, nodeId, jobId);
  if (job.status !== "running") return { cancel: true }; // ya cerrado en el servidor: el nodo debe soltarlo
  await db
    .update(aiJobs)
    .set({ progress: body.progress, progressMessage: body.message, leaseExpiresAt: new Date(now.getTime() + JOB_LEASE_SEC * 1000) })
    .where(eq(aiJobs.id, jobId));
  return { cancel: job.cancelRequested };
}

/** Latido del nodo con un trabajo activo: renueva su arrendamiento y avisa si debe cancelarse. */
export async function renewLease(db: Db, nodeId: string, jobId: string | null, now = new Date()): Promise<string[]> {
  if (!jobId) return [];
  const [job] = await db.select().from(aiJobs).where(eq(aiJobs.id, jobId)).limit(1);
  if (!job || job.nodeId !== nodeId) return [jobId]; // el servidor ya no lo considera suyo: que lo suelte
  if (job.status !== "running") return [jobId];
  await db.update(aiJobs).set({ leaseExpiresAt: new Date(now.getTime() + JOB_LEASE_SEC * 1000) }).where(eq(aiJobs.id, jobId));
  return job.cancelRequested ? [jobId] : [];
}

export async function completeJob(db: Db, nodeId: string, jobId: string, raw: unknown, now = new Date()): Promise<void> {
  const body = completeBodySchema.parse(raw);
  const job = await ownedRunningJob(db, nodeId, jobId);
  if (job.status !== "running") throw new DomainError("job_not_running", "El trabajo ya no está en ejecución.");
  const wavs = await db.select({ id: aiAssets.id }).from(aiAssets).where(and(eq(aiAssets.jobId, jobId), eq(aiAssets.format, "wav"), isNull(aiAssets.deletedAt)));
  if (job.cancelRequested) {
    await db.update(aiJobs).set({ status: "cancelled", finishedAt: now, leaseExpiresAt: null, progressMessage: "Cancelado" }).where(eq(aiJobs.id, jobId));
    return;
  }
  if (wavs.length === 0) throw new DomainError("job_no_output", "No se puede completar un trabajo sin audio.");
  await db
    .update(aiJobs)
    .set({ status: "succeeded", progress: 100, progressMessage: "Listo", metrics: body.metrics, finishedAt: now, leaseExpiresAt: null, error: null })
    .where(eq(aiJobs.id, jobId));
}

/** Fallo informado por el nodo: reintenta con espera creciente si es transitorio y quedan intentos. */
export async function failJob(db: Db, nodeId: string, jobId: string, raw: unknown, now = new Date()): Promise<{ willRetry: boolean }> {
  const body = failBodySchema.parse(raw);
  const job = await ownedRunningJob(db, nodeId, jobId);
  if (job.status !== "running") return { willRetry: false };
  if (body.cancelled || job.cancelRequested) {
    await db.update(aiJobs).set({ status: "cancelled", finishedAt: now, leaseExpiresAt: null, progressMessage: "Cancelado" }).where(eq(aiJobs.id, jobId));
    return { willRetry: false };
  }
  if (body.retryable && job.attempts < job.maxAttempts) {
    await db
      .update(aiJobs)
      .set({
        status: "queued",
        nodeId: null,
        leaseExpiresAt: null,
        progress: 0,
        progressMessage: `Reintentando (${job.attempts}/${job.maxAttempts}): ${body.error.slice(0, 120)}`,
        error: body.error,
        notBefore: new Date(now.getTime() + backoffMs(job.attempts)),
      })
      .where(eq(aiJobs.id, jobId));
    return { willRetry: true };
  }
  await db.update(aiJobs).set({ status: "failed", finishedAt: now, leaseExpiresAt: null, error: body.error, progressMessage: "Falló" }).where(eq(aiJobs.id, jobId));
  return { willRetry: false };
}
