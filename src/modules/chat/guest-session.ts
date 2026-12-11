import { cookies } from "next/headers";
import type { Db } from "@/lib/db";
import { GUEST_COOKIE, guestByToken, type Guest } from "./guests";

/** El invitado de esta petición (por su cookie), solo si no hay sesión de cuenta. Lee cookies: va dentro de la petición. */
export async function currentGuest(db: Db, hasUser: boolean): Promise<Guest | null> {
  if (hasUser) return null;
  return guestByToken(db, (await cookies()).get(GUEST_COOKIE)?.value);
}
