import { createHash, randomBytes } from "node:crypto";
import { eq, inArray, lt, or, sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { spaceProfiles } from "@/modules/spaces/schema";
import { users } from "@/modules/users/schema";
import { chatGuests, chatMutes } from "./schema";
import { LINK } from "./service";

/** Un invitado inactivo este tiempo pierde su nombre y su sesión. */
export const GUEST_IDLE_MS = 24 * 3600_000;
export const GUEST_COOKIE = "sf_guest";
/** La actividad solo se anota si pasaron varios minutos desde la última vez. */
const TOUCH_MS = 5 * 60_000;

export type Guest = { id: string; nickname: string; clientId: string };

const NAME = /^[\p{L}\p{N}][\p{L}\p{N}\p{M} _.'’-]{1,39}$/u;
/** Nombres que sugieren ser del equipo. */
const RESERVED_PART = /(admin|moderad|stereoface|staff|oficial|soporte)/;
const RESERVED_EXACT = new Set(["mod", "dj", "jefe", "jefa", "altavoz", "locutor", "locutora", "sistema", "invitado"]);

const hash = (token: string) => createHash("sha256").update(token).digest("hex");
/** Identificador de un invitado en la sala, la presencia y los silencios. */
export const clientOf = (id: string) => `g${id.replace(/-/g, "")}`;

/** Sin mayúsculas, tildes ni separadores: «María José» y «maria_jose» son el mismo nombre. */
export const nameKey = (name: string): string =>
  name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[\s_.'’-]/g, "");

async function purge(db: Db, now: Date) {
  await db.delete(chatGuests).where(lt(chatGuests.lastSeenAt, new Date(now.getTime() - GUEST_IDLE_MS)));
}

/** Crea el invitado. El nombre no puede parecerse al de una cuenta ni al de otro invitado activo. */
export async function createGuest(db: Db, raw: string, now: Date = new Date()): Promise<{ token: string; guest: Guest }> {
  const nickname = raw.replace(/\s+/g, " ").trim();
  if (!NAME.test(nickname)) throw new DomainError("bad_name", "El nombre tiene de 2 a 40 letras o números.");
  if (LINK.test(nickname)) throw new DomainError("bad_name", "El nombre no puede ser un enlace.");
  const key = nameKey(nickname);
  if (RESERVED_PART.test(key) || RESERVED_EXACT.has(key)) throw new DomainError("name_reserved", "Ese nombre está reservado. Elige otro.");

  await purge(db, now);
  const lower = nickname.toLowerCase();
  const [account] = await db
    .select({ id: users.id })
    .from(users)
    .leftJoin(spaceProfiles, eq(spaceProfiles.userId, users.id))
    .where(or(sql`lower(${users.name}) = ${lower}`, sql`lower(${spaceProfiles.username}) = ${lower}`, sql`lower(${spaceProfiles.displayName}) = ${lower}`))
    .limit(1);
  const taken = new DomainError("name_taken", "Ese nombre ya está en uso o pertenece a una cuenta. Elige otro.");
  if (account) throw taken;
  const [other] = await db.select({ id: chatGuests.id }).from(chatGuests).where(eq(chatGuests.nicknameKey, key));
  if (other) throw taken;

  const token = randomBytes(32).toString("base64url");
  try {
    const [row] = await db.insert(chatGuests).values({ tokenHash: hash(token), nickname, nicknameKey: key, createdAt: now, lastSeenAt: now }).returning({ id: chatGuests.id });
    return { token, guest: { id: row.id, nickname, clientId: clientOf(row.id) } };
  } catch (error) {
    // Índice único del nombre: otro invitado lo tiene (o lo acaba de tomar).
    const e = error as { code?: string; cause?: { code?: string } };
    if (e.code === "23505" || e.cause?.code === "23505") throw taken;
    throw error;
  }
}

/** El invitado de esa cookie, si sigue activo. Anota su actividad (cada tanto). */
export async function guestByToken(db: Db, token: string | null | undefined, now: Date = new Date()): Promise<Guest | null> {
  if (!token || token.length > 100) return null;
  const [row] = await db.select().from(chatGuests).where(eq(chatGuests.tokenHash, hash(token)));
  if (!row) return null;
  if (now.getTime() - row.lastSeenAt.getTime() > GUEST_IDLE_MS) {
    await db.delete(chatGuests).where(eq(chatGuests.id, row.id));
    return null;
  }
  if (now.getTime() - row.lastSeenAt.getTime() > TOUCH_MS) await db.update(chatGuests).set({ lastSeenAt: now }).where(eq(chatGuests.id, row.id));
  return { id: row.id, nickname: row.nickname, clientId: clientOf(row.id) };
}

/** Un invitado silenciado no pide ni mira cámaras. */
export async function assertGuestAllowed(db: Db, guest: Guest, now: Date = new Date()): Promise<void> {
  const [mute] = await db.select({ until: chatMutes.until }).from(chatMutes).where(eq(chatMutes.clientId, guest.clientId));
  if (mute && mute.until.getTime() > now.getTime()) throw new DomainError("chat_muted", "Estás silenciado: por ahora no puedes pedir ni ver cámaras.");
}

/** Nombres de los invitados que están detrás de esas claves de presencia (las demás claves se ignoran). */
export async function guestNames(db: Db, keys: string[]): Promise<string[]> {
  const ids = keys.filter((k) => /^g[0-9a-f]{32}$/.test(k)).map((k) => k.slice(1).replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-"));
  if (!ids.length) return [];
  const rows = await db.select({ nickname: chatGuests.nickname }).from(chatGuests).where(inArray(chatGuests.id, ids));
  return rows.map((r) => r.nickname).sort((a, b) => a.localeCompare(b));
}

/** Cabecera Set-Cookie del invitado: HttpOnly, SameSite=Lax, Secure en producción. */
export const guestCookie = (token: string): string =>
  `${GUEST_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${GUEST_IDLE_MS / 1000 * 7}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;
