import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbHandle } from "@/lib/db";
import { can, ForbiddenError, type Actor } from "@/lib/rbac";
import { users } from "@/db/schema";
import { listRooms, moveRoom } from "@/modules/chat/rooms";
import { ADMIN_NAV } from "@/ui/admin/nav";
import { makeDb } from "./helpers";

let h: DbHandle;
let admin: Actor;
let editor: Actor;
const mk = async (role: Actor["role"]): Promise<Actor> => {
  const [u] = await h.db.insert(users).values({ email: `${role}@example.com`, name: role, role }).returning();
  return { id: u.id, role: u.role };
};
beforeAll(async () => {
  h = await makeDb();
  admin = await mk("admin");
  editor = await mk("editor");
});
afterAll(() => h.close());

const slugs = async () => (await listRooms(h.db, { signedIn: true })).map((r) => r.slug);

describe("panel de salas", () => {
  it("«Salas» aparece en el menú solo a administradores", () => {
    const item = ADMIN_NAV.flatMap((g) => g.items).find((i) => i.href === "/admin/salas")!;
    expect(item.label).toBe("Salas");
    expect(can("admin", item.permission)).toBe(true);
    expect(can("editor", item.permission)).toBe(false);
    expect(can("locutor", item.permission)).toBe(false);
  });

  it("el administrador cambia el orden; en los extremos no pasa nada", async () => {
    const rooms = await listRooms(h.db, { signedIn: true });
    const indie = rooms.find((r) => r.slug === "indie")!;
    await expect(moveRoom(h.db, editor, indie.id, -1)).rejects.toBeInstanceOf(ForbiddenError);
    await moveRoom(h.db, admin, indie.id, -1);
    expect(await slugs()).toEqual(["general", "indie", "electronica"]);
    await moveRoom(h.db, admin, indie.id, -1);
    await moveRoom(h.db, admin, indie.id, -1);
    expect(await slugs()).toEqual(["indie", "general", "electronica"]);
  });
});
