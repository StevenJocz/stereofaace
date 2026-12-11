import { createHash } from "node:crypto";
import { and, desc, eq, isNotNull, lt } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { chatIpMutes, messages } from "./schema";

/** El silencio por conexión dura como mucho esto: una red compartida (casa, oficina, colegio) no queda callada horas. */
export const IP_MUTE_MAX_MINUTES = 60;
/** Las IP (solo su hash) guardadas junto a los mensajes se borran pasado este tiempo. */
const IP_KEEP_MS = 24 * 3600_000;
const PURGE_EVERY_MS = 10 * 60_000;

/**
 * Hash de la IP: no se guarda nunca la dirección. Conviene fijar CHAT_IP_SECRET en producción; sin él, el hash se
 * podría calcular para todas las direcciones IPv4 y deshacerse.
 */
export const ipHash = (ip: string): string => createHash("sha256").update(`stereoface-chat-ip:${process.env.CHAT_IP_SECRET ?? ""}:${ip}`).digest("hex").slice(0, 32);

/** Silencia esa conexión; nunca más de una hora. */
export async function muteIp(db: Db, hash: string, minutes: number, createdBy: string | null, now: Date): Promise<void> {
  const until = new Date(now.getTime() + Math.min(minutes, IP_MUTE_MAX_MINUTES) * 60_000);
  await db.insert(chatIpMutes).values({ ipHash: hash, until, createdBy, createdAt: now }).onConflictDoUpdate({ target: chatIpMutes.ipHash, set: { until, createdBy, createdAt: now } });
}

export async function isIpMuted(db: Db, hash: string, now: Date): Promise<boolean> {
  const [m] = await db.select({ until: chatIpMutes.until }).from(chatIpMutes).where(eq(chatIpMutes.ipHash, hash));
  return Boolean(m && m.until.getTime() > now.getTime());
}

export async function unmuteIp(db: Db, hash: string): Promise<void> {
  await db.delete(chatIpMutes).where(eq(chatIpMutes.ipHash, hash));
}

/** La conexión más reciente desde la que escribió ese cliente (si aún se conserva). */
export async function lastIpHash(db: Db, clientId: string): Promise<string | null> {
  const [m] = await db.select({ ip: messages.ipHash }).from(messages).where(and(eq(messages.clientId, clientId), isNotNull(messages.ipHash))).orderBy(desc(messages.seq)).limit(1);
  return m?.ip ?? null;
}

let lastPurge = 0;
/** Borra las IP viejas de los mensajes y los silencios vencidos. Se llama al escribir; corre como mucho cada 10 minutos. */
export async function purgeIps(db: Db, now: Date = new Date(), force = true): Promise<void> {
  if (!force && now.getTime() - lastPurge < PURGE_EVERY_MS) return;
  lastPurge = now.getTime();
  await db.update(messages).set({ ipHash: null }).where(and(isNotNull(messages.ipHash), lt(messages.createdAt, new Date(now.getTime() - IP_KEEP_MS))));
  await db.delete(chatIpMutes).where(lt(chatIpMutes.until, now));
}
