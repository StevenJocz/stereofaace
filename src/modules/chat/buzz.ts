import type { Db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { blockedIds } from "./blocks";
import { publish } from "./hub";
import { statusOf, userIdsIn, welcomeName } from "./presence";

/** Tiempo mínimo entre dos zumbidos de la misma persona a la misma persona. */
export const BUZZ_COOLDOWN_MS = 30_000;
/** A cuántas personas distintas puede enviar zumbidos alguien en un minuto. */
const MAX_TARGETS_PER_MINUTE = 5;

// En memoria del proceso, como la presencia: no se guarda historial de zumbidos.
const g = globalThis as unknown as { __sfBuzz?: Map<string, number> };
const last = (g.__sfBuzz ??= new Map<string, number>());

export const resetBuzzCooldowns = () => last.clear();

/**
 * Zumbido estilo MSN: la otra persona ve temblar su sala un instante. Solo entre cuentas dentro de la sala, nunca con un
 * bloqueo de por medio, ni a quien está en «Ocupado», y con esperas para que no se use para molestar.
 */
export async function sendBuzz(db: Db, roomId: string, fromId: string, toId: string, now: number = Date.now()): Promise<void> {
  if (fromId === toId) throw new DomainError("buzz_self", "No puedes enviarte un zumbido a ti mismo.");
  const present = new Set(userIdsIn(roomId));
  if (!present.has(fromId) || !present.has(toId)) throw new DomainError("buzz_not_present", "Esa persona no está ahora en la sala.");
  // Mismo mensaje en los dos sentidos: no se revela quién bloqueó a quién.
  if ((await blockedIds(db, toId)).includes(fromId) || (await blockedIds(db, fromId)).includes(toId)) throw new DomainError("buzz_blocked", "No puedes enviar un zumbido a esta persona.");
  if (statusOf(roomId, toId) === "busy") throw new DomainError("buzz_busy", "Esa persona está ocupada y no recibe zumbidos.");
  const pair = `${fromId}>${toId}`;
  if (now - (last.get(pair) ?? -Infinity) < BUZZ_COOLDOWN_MS) throw new DomainError("buzz_cooldown", "Acabas de enviarle un zumbido. Espera un momento.");
  const recent = [...last].filter(([k, t]) => k.startsWith(`${fromId}>`) && now - t < 60_000);
  if (recent.length >= MAX_TARGETS_PER_MINUTE) throw new DomainError("buzz_cooldown", "Has enviado muchos zumbidos seguidos. Espera un momento.");
  last.set(pair, now);
  for (const [k, t] of last) if (now - t > 60_000) last.delete(k); // no crece sin límite
  publish({ type: "buzz", roomId, toUserId: toId, fromName: (await welcomeName(db, fromId, roomId)) ?? "Alguien" });
}
