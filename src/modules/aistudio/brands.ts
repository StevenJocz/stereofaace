import { asc, eq } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { assertCan, type Actor } from "@/lib/rbac";
import { recordAudit } from "@/modules/users/audit";
import { brandSchema } from "./contracts";
import { requireEnabled } from "./nodes";
import { aiBrands, aiVoices } from "./schema";

export type BrandView = Omit<typeof aiBrands.$inferSelect, "createdBy" | "createdAt" | "updatedAt"> & { createdAt: string; updatedAt: string };
const view = (r: typeof aiBrands.$inferSelect): BrandView => ({ id: r.id, name: r.name, slogan: r.slogan, guide: r.guide, voiceId: r.voiceId, language: r.language, stylePrompt: r.stylePrompt, speed: r.speed, targetLufs: r.targetLufs, sampleText: r.sampleText, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString() });

async function checkVoice(db: Db, voiceId: string | null): Promise<void> {
  if (!voiceId) return;
  const [v] = await db.select({ id: aiVoices.id }).from(aiVoices).where(eq(aiVoices.id, voiceId)).limit(1);
  if (!v) throw new DomainError("voice_not_found", "La voz elegida no existe.");
}

export async function listBrands(db: Db, actor: Actor | null): Promise<BrandView[]> {
  requireEnabled();
  assertCan(actor, "aistudio:read");
  return (await db.select().from(aiBrands).orderBy(asc(aiBrands.name))).map(view);
}

export async function createBrand(db: Db, actor: Actor | null, raw: unknown): Promise<BrandView> {
  requireEnabled();
  assertCan(actor, "aistudio:create");
  const b = brandSchema.parse(raw);
  await checkVoice(db, b.voiceId);
  try {
    const [row] = await db.insert(aiBrands).values({ ...b, createdBy: actor.id }).returning();
    await recordAudit(db, { userId: actor.id, action: "aistudio.brand.create", entity: "ai_brand", entityId: row!.id, diff: { name: b.name } });
    return view(row!);
  } catch (e) {
    if (/ai_brands_name_uq|duplicate key|unique/i.test(String((e as Error).message) + String((e as { cause?: Error }).cause?.message ?? ""))) throw new DomainError("brand_exists", "Ya hay una marca con ese nombre.");
    throw e;
  }
}

export async function updateBrand(db: Db, actor: Actor | null, id: string, raw: unknown): Promise<BrandView> {
  requireEnabled();
  assertCan(actor, "aistudio:update");
  const b = brandSchema.parse(raw);
  await checkVoice(db, b.voiceId);
  try {
    const [row] = await db.update(aiBrands).set({ ...b, updatedAt: new Date() }).where(eq(aiBrands.id, id)).returning();
    if (!row) throw new DomainError("brand_not_found", "La marca no existe.");
    await recordAudit(db, { userId: actor.id, action: "aistudio.brand.update", entity: "ai_brand", entityId: id, diff: { name: b.name } });
    return view(row);
  } catch (e) {
    if (e instanceof DomainError) throw e;
    if (/ai_brands_name_uq|duplicate key|unique/i.test(String((e as Error).message) + String((e as { cause?: Error }).cause?.message ?? ""))) throw new DomainError("brand_exists", "Ya hay una marca con ese nombre.");
    throw e;
  }
}

export async function deleteBrand(db: Db, actor: Actor | null, id: string): Promise<void> {
  requireEnabled();
  assertCan(actor, "aistudio:delete");
  const rows = await db.delete(aiBrands).where(eq(aiBrands.id, id)).returning({ id: aiBrands.id });
  if (rows.length === 0) throw new DomainError("brand_not_found", "La marca no existe.");
  await recordAudit(db, { userId: actor.id, action: "aistudio.brand.delete", entity: "ai_brand", entityId: id });
}
