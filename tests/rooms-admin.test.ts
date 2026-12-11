import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbHandle } from "@/lib/db";
import { ForbiddenError, type Actor } from "@/lib/rbac";
import { users } from "@/db/schema";
import { GENERAL_ID } from "@/modules/chat/conversations";
import { createRoom, getRoom, listRooms, setRoomArchived, updateRoom } from "@/modules/chat/rooms";
import { makeDb } from "./helpers";

let h: DbHandle;
let admin: Actor;
let locutor: Actor;
const mk = async (role: Actor["role"], name: string): Promise<Actor> => {
  const [u] = await h.db.insert(users).values({ email: `${name}@example.com`, name, role }).returning();
  return { id: u.id, role: u.role };
};
beforeAll(async () => {
  h = await makeDb();
  admin = await mk("admin", "admin");
  locutor = await mk("locutor", "locutor");
});
afterAll(() => h.close());

const valid = { title: "Techno", slug: "techno", frequency: "107.7", description: "Solo techno", rules: "Respeto", publicRead: true };

describe("salas", () => {
  it("nacen General, Electrónica e Indie con su frecuencia", async () => {
    const rooms = await listRooms(h.db, { signedIn: false });
    expect(rooms.map((r) => [r.slug, r.frequency])).toEqual([["general", "88.1"], ["electronica", "94.5"], ["indie", "101.3"]]);
  });

  it("solo un administrador crea salas, sin repetir dirección", async () => {
    await expect(createRoom(h.db, locutor, valid)).rejects.toThrow(ForbiddenError);
    await expect(createRoom(h.db, null, valid)).rejects.toThrow(ForbiddenError);
    await expect(createRoom(h.db, admin, { ...valid, slug: "indie" })).rejects.toMatchObject({ code: "room_exists" });
    await expect(createRoom(h.db, admin, { ...valid, frequency: "alta" })).rejects.toThrow();
    const room = await createRoom(h.db, admin, valid);
    expect(room).toMatchObject({ slug: "techno", position: 3, archived: false });
    await updateRoom(h.db, admin, room.id, { ...valid, title: "Techno duro", publicRead: false });
    await expect(updateRoom(h.db, locutor, room.id, valid)).rejects.toThrow(ForbiddenError);
    await expect(getRoom(h.db, "techno", { signedIn: false })).rejects.toMatchObject({ code: "auth_required" });
    expect(await getRoom(h.db, "techno", { signedIn: true })).toMatchObject({ title: "Techno duro" });
    expect((await listRooms(h.db, { signedIn: false })).map((r) => r.slug)).not.toContain("techno");
  });

  it("archivar la saca de en medio sin borrarla", async () => {
    const [techno] = (await listRooms(h.db, { signedIn: true })).filter((r) => r.slug === "techno");
    await expect(setRoomArchived(h.db, locutor, techno.id, true)).rejects.toThrow(ForbiddenError);
    await setRoomArchived(h.db, admin, techno.id, true);
    await expect(getRoom(h.db, "techno", { signedIn: true })).rejects.toMatchObject({ code: "not_found" });
    expect((await listRooms(h.db, { signedIn: true, includeArchived: true })).find((r) => r.slug === "techno")?.archived).toBe(true);
    await setRoomArchived(h.db, admin, techno.id, false);
    expect((await getRoom(h.db, "techno", { signedIn: true })).archived).toBe(false);
  });

  it("General no se archiva", async () => {
    await expect(setRoomArchived(h.db, admin, GENERAL_ID, true)).rejects.toMatchObject({ code: "room_protected" });
  });
});
