import { createHash, randomUUID } from "node:crypto";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { assertCan, type Actor } from "@/lib/rbac";
import { removeStoredMedia, storeBytesAtomically } from "@/modules/media/storage";
import { recordAudit } from "@/modules/users/audit";
import { validateAudioUpload } from "@/modules/studio/audio-validation";
import { AI_STUDIO_ROOT, MAX_REFERENCE_BYTES } from "./config";
import { referenceVoiceSchema } from "./contracts";
import { requireEnabled } from "./nodes";
import { BUILTIN_VOICES } from "./providers";
import { aiAssets, aiVoices } from "./schema";

export type VoiceView = {
  id: string;
  name: string;
  source: string;
  provider: string;
  gender: string;
  language: string;
  accent: string;
  description: string;
  favorite: boolean;
  defaults: Record<string, number>;
  hasConsent: boolean;
  consentHolder: string | null;
};

const view = (r: typeof aiVoices.$inferSelect): VoiceView => ({
  id: r.id,
  name: r.name,
  source: r.source,
  provider: r.provider,
  gender: r.gender,
  language: r.language,
  accent: r.accent,
  description: r.description,
  favorite: r.favorite,
  defaults: r.defaults,
  hasConsent: !!r.consentAt,
  consentHolder: r.consentHolder,
});

/** Registra las voces integradas la primera vez (idempotente). */
export async function ensureBuiltinVoices(db: Db): Promise<void> {
  await db
    .insert(aiVoices)
    .values(BUILTIN_VOICES.map((v) => ({ ...v, source: "builtin" })))
    .onConflictDoNothing();
}

export async function listVoices(db: Db, actor: Actor | null): Promise<VoiceView[]> {
  requireEnabled();
  assertCan(actor, "aistudio:read");
  await ensureBuiltinVoices(db);
  const rows = await db.select().from(aiVoices).where(isNull(aiVoices.deletedAt)).orderBy(desc(aiVoices.favorite), asc(aiVoices.name));
  return rows.map(view);
}

export async function setVoiceFavorite(db: Db, actor: Actor | null, id: string, favorite: boolean): Promise<void> {
  requireEnabled();
  assertCan(actor, "aistudio:update");
  const rows = await db.update(aiVoices).set({ favorite }).where(and(eq(aiVoices.id, id), isNull(aiVoices.deletedAt))).returning({ id: aiVoices.id });
  if (rows.length === 0) throw new DomainError("voice_not_found", "La voz no existe.");
}

/**
 * Crea una voz a partir de una muestra. Exige el consentimiento explícito del propietario de la voz y lo deja
 * registrado (quién, cuándo y con qué declaración). La muestra es privada y solo la descarga el nodo que ejecuta un
 * trabajo con esa voz.
 */
export async function createReferenceVoice(db: Db, actor: Actor | null, raw: unknown, file: File, root = AI_STUDIO_ROOT): Promise<VoiceView> {
  requireEnabled();
  assertCan(actor, "aistudio:create");
  const meta = referenceVoiceSchema.parse(raw);
  const valid = await validateAudioUpload(file, MAX_REFERENCE_BYTES);
  if (!valid.ok) throw new DomainError("reference_bad_audio", valid.message);
  const storageKey = randomUUID();
  await storeBytesAtomically(root, storageKey, valid.bytes);
  try {
    return await db.transaction(async (tx) => {
      const [asset] = await tx
        .insert(aiAssets)
        .values({
          kind: "voice_ref",
          format: valid.extension,
          storageKey,
          mime: valid.mime,
          bytes: valid.bytes.byteLength,
          sha256: createHash("sha256").update(valid.bytes).digest("hex"),
          label: `Muestra de ${meta.name}`,
          createdBy: actor.id,
        })
        .returning({ id: aiAssets.id });
      const [voice] = await tx
        .insert(aiVoices)
        .values({
          name: meta.name,
          source: "reference",
          provider: "chatterbox",
          providerVoice: "",
          gender: meta.gender,
          language: meta.language,
          accent: meta.accent,
          description: meta.description,
          referenceAssetId: asset!.id,
          consentHolder: meta.consentHolder,
          consentStatement: meta.consentStatement,
          consentAt: new Date(),
          consentBy: actor.id,
          createdBy: actor.id,
        })
        .returning();
      await recordAudit(tx as unknown as Db, {
        userId: actor.id,
        action: "aistudio.voice.create_reference",
        entity: "ai_voice",
        entityId: voice!.id,
        diff: { name: meta.name, consentHolder: meta.consentHolder },
      });
      return view(voice!);
    });
  } catch (error) {
    await removeStoredMedia(root, storageKey).catch(() => undefined);
    throw error;
  }
}

/** Elimina PERMANENTEMENTE una voz de muestra y su archivo. Las voces integradas no se eliminan. */
export async function deleteReferenceVoice(db: Db, actor: Actor | null, id: string, root = AI_STUDIO_ROOT): Promise<void> {
  requireEnabled();
  assertCan(actor, "aistudio:delete");
  const [voice] = await db.select().from(aiVoices).where(eq(aiVoices.id, id)).limit(1);
  if (!voice) throw new DomainError("voice_not_found", "La voz no existe.");
  if (voice.source !== "reference") throw new DomainError("voice_builtin", "Las voces integradas no se pueden eliminar.");
  const [asset] = voice.referenceAssetId ? await db.select().from(aiAssets).where(eq(aiAssets.id, voice.referenceAssetId)).limit(1) : [];
  await db.delete(aiVoices).where(eq(aiVoices.id, id));
  if (asset) {
    await db.delete(aiAssets).where(eq(aiAssets.id, asset.id));
    await removeStoredMedia(root, asset.storageKey);
  }
  await recordAudit(db, { userId: actor.id, action: "aistudio.voice.delete", entity: "ai_voice", entityId: id, diff: { name: voice.name } });
}
