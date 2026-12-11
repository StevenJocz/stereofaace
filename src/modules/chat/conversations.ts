import { eq } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { conversations } from "./schema";

/** La sala pública de siempre. La crea la migración 0020. */
export const GENERAL_ID = "00000000-0000-4000-8000-000000000001";

/**
 * Única puerta de acceso a una conversación. Por ahora solo se abren las salas públicas: cualquier otro tipo se
 * deniega como si no existiera.
 */
export async function assertRoomAccess(db: Db, conversationId: string): Promise<void> {
  const [c] = await db.select({ kind: conversations.kind }).from(conversations).where(eq(conversations.id, conversationId));
  if (c?.kind !== "room") throw new DomainError("not_found", "Esa conversación no existe.");
}
