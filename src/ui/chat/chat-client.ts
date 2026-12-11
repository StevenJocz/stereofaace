import type { ChatPowers } from "@/modules/chat/roles";
import type { PublicMessage, PublicRequest } from "@/modules/chat/service";

/** Suma los mensajes nuevos a los que ya hay, sin repetir y con un tope para que la lista no crezca sin fin. */
export function mergeMessages(current: PublicMessage[], incoming: PublicMessage[], cap = 1000): PublicMessage[] {
  if (incoming.length === 0) return current;
  const seen = new Set(current.map((m) => m.id));
  const merged = [...current, ...incoming.filter((m) => !seen.has(m.id))].sort((a, b) => a.id - b.id);
  return merged.length > cap ? merged.slice(merged.length - cap) : merged;
}

/** Estado tras (re)conectar: se suman los perdidos y se quitan los borrados mientras no había conexión. */
export function applyHello(current: PublicMessage[], incoming: PublicMessage[], removed: number[]): PublicMessage[] {
  const gone = new Set(removed);
  return mergeMessages(current, incoming).filter((m) => !gone.has(m.id));
}

export type Me = ChatPowers & { blocked: "banned" | "muted" | null };

export type ChatConfig = { enabled: boolean; requestsEnabled: boolean };
/** Quién mira: ¿tiene cuenta? y, si puede escribir, con qué apodo (su @usuario). `nickname: null` con cuenta = suspendida del chat. */
export type Viewer = { signedIn: boolean; nickname: string | null; guest?: boolean; style?: { text: string; bubble: string } | null };
export type MessagesResponse = { config: ChatConfig; messages: PublicMessage[]; last: number; hasMore: boolean; viewer: Viewer };
export type RequestsResponse = { config: ChatConfig; requests: PublicRequest[]; viewer: Viewer };

export async function postJson<T>(url: string, body: unknown): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = (await res.json().catch(() => ({}))) as T & { error?: string };
    return res.ok ? { ok: true, data } : { ok: false, error: data.error ?? "No se pudo enviar." };
  } catch {
    return { ok: false, error: "Sin conexión. Inténtalo de nuevo." };
  }
}
