import type { PublicMessage } from "./service";

/**
 * Avisos del chat entre quien escribe y las conexiones abiertas. Vive en la memoria del proceso: sirve con un solo
 * contenedor web (con varios habría que pasar a LISTEN/NOTIFY de PostgreSQL).
 */
export type HubEvent =
  | { type: "message"; roomId: string; message: PublicMessage; clientId: string }
  | { type: "delete"; roomId: string; id: number }
  /** Sin sala: cambió algo de todas (interruptor general del chat). */
  | { type: "state"; roomId?: string }
  | { type: "me"; clientId: string }
  /** Cambió a quién bloquea esa persona. */
  | { type: "blocks"; clientId: string }
  /** Entró o salió alguien de la sala, o cambió un rango. */
  | { type: "presence"; roomId: string }
  /** Alguien con cuenta abrió la sala: aviso de bienvenida para todos (no se guarda). */
  | { type: "welcome"; roomId: string; name: string; userId: string }
  /** Cambió una solicitud de cámara: solo les interesa a estas cuentas. */
  | { type: "cameras"; userIds: string[] }
  /** Zumbido para una cuenta de la sala. */
  | { type: "buzz"; roomId: string; toUserId: string; fromName: string };

type Listener = (e: HubEvent) => void;

// En globalThis para que todas las rutas compartan el mismo conjunto aunque Next las empaquete por separado.
const g = globalThis as unknown as { __sfChatHub?: Set<Listener> };
const listeners = (g.__sfChatHub ??= new Set<Listener>());

export function subscribe(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function publish(e: HubEvent): void {
  for (const fn of listeners) {
    try {
      fn(e);
    } catch (error) {
      console.error("[chat] aviso", error);
    }
  }
}

export const subscriberCount = () => listeners.size;
