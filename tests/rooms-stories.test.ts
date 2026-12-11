import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbHandle } from "@/lib/db";
import { ForbiddenError, type Actor } from "@/lib/rbac";
import { users } from "@/db/schema";
import type { SessionUser } from "@/modules/users/auth";
import { block } from "@/modules/chat/blocks";
import { banUser, setRoomRole } from "@/modules/chat/moderation";
import { createRoom } from "@/modules/chat/rooms";
import { storiesHandler } from "@/modules/chat/rooms-http";
import { postMessage, saveChatConfig } from "@/modules/chat/service";
import { addStory, listStories, readStoryImage, removeStory } from "@/modules/chat/stories";
import { makeDb } from "./helpers";

const INDIE = "00000000-0000-4000-8000-000000000003";
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
let h: DbHandle;
let root: string;
let n = 0;
const mk = async (role: Actor["role"] = "oyente"): Promise<SessionUser> => {
  const name = `st${++n}`;
  const [u] = await h.db.insert(users).values({ email: `${name}@example.com`, name, role }).returning();
  return { id: u.id, role: u.role, email: u.email, name };
};
let admin: SessionUser, jefa: SessionUser, mod: SessionUser, voz: SessionUser, voz2: SessionUser, miembro: SessionUser;
beforeAll(async () => {
  h = await makeDb();
  root = await mkdtemp(path.join(tmpdir(), "sf-historias-"));
  [admin, jefa, mod, voz, voz2, miembro] = [await mk("admin"), await mk(), await mk(), await mk(), await mk(), await mk()];
  await saveChatConfig(h.db, admin, { enabled: true, requestsEnabled: true });
  await setRoomRole(h.db, admin, INDIE, jefa.id, "boss");
  await setRoomRole(h.db, admin, INDIE, mod.id, "moderator");
  await setRoomRole(h.db, admin, INDIE, voz.id, "speaker");
  await setRoomRole(h.db, admin, INDIE, voz2.id, "speaker");
});
afterAll(async () => {
  await h.close();
  await rm(root, { recursive: true, force: true });
});

const png = () => new File([PNG], "foto.png", { type: "image/png" });

describe("historias", () => {
  it("solo las sube quien tiene rango; duran 24 horas y no exponen ids", async () => {
    await expect(addStory(h.db, miembro, INDIE, { text: "hola" }, root)).rejects.toThrow(ForbiddenError);
    const s = await addStory(h.db, voz, INDIE, { text: "Sesión a las 8" }, root);
    const list = await listStories(h.db, INDIE, null, root);
    expect(list).toMatchObject([{ id: s.id, role: "speaker", text: "Sesión a las 8", imageUrl: null, canDelete: false }]);
    expect(JSON.stringify(list)).not.toContain(voz.id);
    expect(await listStories(h.db, INDIE, null, root, new Date(Date.now() + 25 * 3600_000))).toHaveLength(0);
  });

  it("rechaza lo vacío, los enlaces, lo que no es imagen y la sexta activa", async () => {
    await expect(addStory(h.db, voz2, INDIE, {}, root)).rejects.toMatchObject({ code: "bad_story" });
    await expect(addStory(h.db, voz2, INDIE, { text: "entra a www.spam.com" }, root)).rejects.toMatchObject({ code: "bad_story" });
    await expect(addStory(h.db, voz2, INDIE, { text: "x".repeat(201) }, root)).rejects.toMatchObject({ code: "bad_story" });
    await expect(addStory(h.db, voz2, INDIE, { file: new File(["<svg/>"], "a.png", { type: "image/png" }) }, root)).rejects.toMatchObject({ code: "bad_image" });
    await expect(addStory(h.db, voz2, INDIE, { file: new File([new Uint8Array(1_900_000)], "a.png", { type: "image/png" }) }, root)).rejects.toMatchObject({ code: "image_too_big" });
    for (let i = 0; i < 5; i++) await addStory(h.db, voz2, INDIE, { text: `número ${i}` }, root);
    await expect(addStory(h.db, voz2, INDIE, { text: "una más" }, root)).rejects.toMatchObject({ code: "story_limit" });
  });

  it("borra el autor o el equipo; el moderador no borra las del jefe; el archivo se va", async () => {
    const mine = await addStory(h.db, jefa, INDIE, { file: png(), text: "foto" }, root);
    expect(await readStoryImage(h.db, mine.id, null, root)).toMatchObject({ mime: "image/png" });
    await expect(removeStory(h.db, voz, mine.id, root)).rejects.toThrow(ForbiddenError);
    await expect(removeStory(h.db, mod, mine.id, root)).rejects.toThrow(ForbiddenError);
    const before = (await readdir(root)).length;
    await removeStory(h.db, jefa, mine.id, root);
    expect((await readdir(root)).length).toBe(before - 1);
    expect(await readStoryImage(h.db, mine.id, null, root)).toBeNull();
    const other = await addStory(h.db, voz, INDIE, { text: "fuera de tono" }, root);
    await removeStory(h.db, mod, other.id, root);
  });

  it("lo vencido se borra del disco al listar", async () => {
    await addStory(h.db, jefa, INDIE, { file: png() }, root);
    expect(await readdir(root)).toHaveLength(1);
    await listStories(h.db, INDIE, null, root, new Date(Date.now() + 25 * 3600_000));
    expect(await readdir(root)).toHaveLength(0);
  });

  it("se ocultan las de personas bloqueadas, expulsadas o sin rango", async () => {
    const s = await addStory(h.db, voz, INDIE, { file: png() }, root);
    await postMessage(h.db, { clientId: "u" + voz.id.replace(/-/g, ""), userId: voz.id, nickname: "Voz", text: "hola", roomId: INDIE });
    const seen = async (viewer: string | null) => (await listStories(h.db, INDIE, viewer, root)).some((x) => x.id === s.id);
    const { listMessages } = await import("@/modules/chat/service");
    await block(h.db, miembro.id, { message: (await listMessages(h.db, { roomId: INDIE })).messages.at(-1)!.id });
    expect(await seen(miembro.id)).toBe(false);
    expect(await readStoryImage(h.db, s.id, miembro.id, root)).toBeNull();
    expect(await seen(mod.id)).toBe(true);
    await banUser(h.db, admin, INDIE, voz.id);
    expect(await seen(null)).toBe(false);
    await expect(addStory(h.db, voz, INDIE, { text: "sigo aquí" }, root)).rejects.toThrow(ForbiddenError);
  });

  it("una sala privada no enseña lista ni imagen sin cuenta, y la ruta exige origen propio", async () => {
    const room = await createRoom(h.db, admin, { title: "Privada", slug: "privada", frequency: "90.1", publicRead: false });
    const s = await addStory(h.db, admin, room.id, { file: png() }, root);
    await expect(listStories(h.db, room.id, null, root)).rejects.toMatchObject({ code: "auth_required" });
    expect(await readStoryImage(h.db, s.id, null, root)).toBeNull();
    expect(await readStoryImage(h.db, s.id, miembro.id, root)).not.toBeNull();

    const post = (origin: string) => {
      const body = new FormData();
      body.set("room", "indie");
      body.set("text", "desde la ruta");
      return new Request("http://localhost:3000/api/rooms/stories", { method: "POST", headers: { origin, "content-length": "300" }, body });
    };
    expect((await storiesHandler(h.db, null, post("http://localhost:3000"), root)).status).toBe(401);
    expect((await storiesHandler(h.db, jefa, post("http://malo.example"), root)).status).toBe(403);
    expect((await storiesHandler(h.db, miembro, post("http://localhost:3000"), root)).status).toBe(403);
    expect((await storiesHandler(h.db, jefa, post("http://localhost:3000"), root)).status).toBe(201);
    const res = await storiesHandler(h.db, null, new Request("http://localhost:3000/api/rooms/stories?room=indie"), root);
    expect(await res.json()).toMatchObject({ canPost: false });
  });
});
