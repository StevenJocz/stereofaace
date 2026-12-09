import { and, eq, isNull } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { assertCan, type Actor } from "@/lib/rbac";
import { readStoredMedia } from "@/modules/media/storage";
import type { AzuraClient } from "@/modules/studio/azuracast";
import { systemAzuraClient } from "@/modules/studio/settings";
import { recordAudit } from "@/modules/users/audit";
import { z } from "zod";
import { AI_STUDIO_ROOT, exportSettings, type ExportSettings } from "./config";
import { EXPORT_CATEGORIES, exportKey, sendToDestination } from "./export";
import { requireEnabled } from "./nodes";
import { aiAssets } from "./schema";

export const approveSchema = z.object({
  category: z.enum(EXPORT_CATEGORIES),
  name: z.string().trim().max(80).default(""),
});

export type ApprovalResult = {
  approved: true;
  category: string;
  destination: "off" | "azuracast" | "folder" | "azure-blob";
  files: { id: string; format: string; status: "done" | "failed" | "skipped"; path: string | null; error: string | null }[];
};

/**
 * Aprobar una versión: la marca como aprobada (los dos formatos, WAV y MP3) y, si hay destino configurado, la envía
 * de inmediato a su carpeta (`<destino>/<categoría>/<año>/<mes>/…`). Es un acto humano y explícito: nada se envía sin aprobar,
 * y tampoco se toca la biblioteca ni la programación de la radio. Si el envío falla, queda aprobada y se puede reintentar.
 */
export async function approveAsset(db: Db, actor: Actor | null, assetId: string, raw: unknown, root = AI_STUDIO_ROOT, settings: ExportSettings = exportSettings(), azuraOverride?: AzuraClient): Promise<ApprovalResult> {
  requireEnabled();
  assertCan(actor, "aistudio:update");
  const body = approveSchema.parse(raw);
  const [asset] = await db.select().from(aiAssets).where(and(eq(aiAssets.id, assetId), eq(aiAssets.kind, "voice"), isNull(aiAssets.deletedAt))).limit(1);
  if (!asset || !asset.jobId) throw new DomainError("asset_not_found", "El audio no existe.");
  const siblings = (await db.select().from(aiAssets).where(and(eq(aiAssets.jobId, asset.jobId), eq(aiAssets.kind, "voice"), isNull(aiAssets.deletedAt)))).filter((a) => a.variant === asset.variant);

  const files: ApprovalResult["files"] = [];
  for (const a of siblings) {
    const label = body.name || a.label;
    await db.update(aiAssets).set({ approved: true, category: body.category, label }).where(eq(aiAssets.id, a.id));
    if (settings.driver === "off") {
      files.push({ id: a.id, format: a.format, status: "skipped", path: null, error: null });
      continue;
    }
    if (!settings.formats.includes(a.format as "wav" | "mp3")) {
      files.push({ id: a.id, format: a.format, status: "skipped", path: null, error: null }); // este formato no se envía a este destino
      continue;
    }
    if (a.exportStatus === "done" && a.exportPath) {
      files.push({ id: a.id, format: a.format, status: "done", path: a.exportPath, error: null });
      continue;
    }
    try {
      const bytes = await readStoredMedia(root, a.storageKey);
      if (!bytes) throw new DomainError("asset_not_found", "El archivo ya no está en el servidor.");
      const key = exportKey(settings, body.category, label, a.id, a.format as "wav" | "mp3");
      const azura = settings.driver === "azuracast" ? (azuraOverride ?? (await systemAzuraClient(db))) : undefined;
      const where = await sendToDestination(settings, key, bytes, a.mime, azura);
      await db.update(aiAssets).set({ exportStatus: "done", exportPath: where, exportedAt: new Date(), exportError: null }).where(eq(aiAssets.id, a.id));
      files.push({ id: a.id, format: a.format, status: "done", path: where, error: null });
    } catch (e) {
      const message = e instanceof DomainError ? e.message : "Error inesperado al enviar el archivo.";
      await db.update(aiAssets).set({ exportStatus: "failed", exportError: message }).where(eq(aiAssets.id, a.id));
      files.push({ id: a.id, format: a.format, status: "failed", path: null, error: message });
    }
  }
  await recordAudit(db, {
    userId: actor.id,
    action: "aistudio.asset.approve",
    entity: "ai_asset",
    entityId: assetId,
    diff: { category: body.category, destination: settings.driver, files: files.map((f) => ({ format: f.format, status: f.status })) },
  });
  return { approved: true, category: body.category, destination: settings.driver, files };
}
