import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import type { DbHandle } from "@/lib/db";
import { ForbiddenError, type Actor } from "@/lib/rbac";
import { spaceProfiles, users } from "@/db/schema";
import type { SessionUser } from "@/modules/users/auth";
import { chatModerateHandler } from "@/modules/chat/http";
import { banUser, listSanctioned, listTeam, setRoomRole, unbanUser } from "@/modules/chat/moderation";
import { chatPowers } from "@/modules/chat/roles";
import { deleteMessage, muteClient, postMessage, saveChatConfig, setSpeakersOnly } from "@/modules/chat/service";
import { contrast } from "@/modules/spaces/design";
import { makeDb } from "./helpers";

const ELECTRO = "00000000-0000-4000-8000-000000000002";
const INDIE = "00000000-0000-4000-8000-000000000003";
let h: DbHandle;
let n = 0;
const mk = async (role: Actor["role"] = "oyente"): Promise<SessionUser> => {
  const name = `e${++n}`;
  const [u] = await h.db.insert(users).values({ email: `${name}@example.com`, name, role }).returning();
  return { id: u.id, role: u.role, email: u.email, name };
};
const client = (u: Actor) => "u" + u.id.replace(/-/g, "");
const post = (u: SessionUser, roomId?: string) => postMessage(h.db, { clientId: client(u), userId: u.id, nickname: u.name.padEnd(2, "x"), text: "x", roomId });
const forbidden = (p: Promise<unknown>) => expect(p).rejects.toBeInstanceOf(ForbiddenError);

let admin: SessionUser, jefe: SessionUser, mod: SessionUser, otro: SessionUser, locutor: SessionUser;
beforeAll(async () => {
  h = await makeDb();
  [admin, jefe, mod, otro, locutor] = [await mk("admin"), await mk(), await mk(), await mk(), await mk("locutor")];
  await saveChatConfig(h.db, admin, { enabled: true, requestsEnabled: true });
  await setRoomRole(h.db, admin, INDIE, jefe.id, "boss");
  await setRoomRole(h.db, jefe, INDIE, mod.id, "moderator");
});
afterAll(() => h.close());

describe("equipo de cada sala", () => {
  it("el jefe nombra en su sala y en ninguna otra; el moderador no nombra", async () => {
    expect(await chatPowers(h.db, jefe, INDIE)).toMatchObject({ role: "boss", canModerate: true, canAnnounce: true, assignable: ["moderator", "speaker"] });
    expect(await chatPowers(h.db, jefe, ELECTRO)).toMatchObject({ role: "member", canModerate: false, assignable: [] });
    expect((await chatPowers(h.db, mod)).role).toBe("member"); // General
    await forbidden(setRoomRole(h.db, jefe, INDIE, otro.id, "boss"));
    await forbidden(setRoomRole(h.db, jefe, ELECTRO, otro.id, "speaker"));
    await forbidden(setRoomRole(h.db, mod, INDIE, otro.id, "speaker"));
    await forbidden(setRoomRole(h.db, jefe, INDIE, admin.id, "speaker"));
  });

  it("los roles de una sala no sirven para moderar otra", async () => {
    const m = await post(otro, ELECTRO);
    await forbidden(deleteMessage(h.db, mod, m.id));
    await forbidden(banUser(h.db, mod, ELECTRO, otro.id));
    await forbidden(setSpeakersOnly(h.db, mod, true, ELECTRO));
    await forbidden(muteClient(h.db, jefe, client(otro), 10, new Date(), ELECTRO));
    await forbidden(listSanctioned(h.db, jefe, ELECTRO));
    await forbidden(listTeam(h.db, jefe, ELECTRO));
  });

  it("el estudio modera General, no las demás salas", async () => {
    expect((await chatPowers(h.db, locutor)).canModerate).toBe(true);
    expect((await chatPowers(h.db, locutor, INDIE)).canModerate).toBe(false);
  });

  it("expulsar y silenciar valen solo en esa sala", async () => {
    await expect(banUser(h.db, mod, INDIE, jefe.id)).rejects.toMatchObject({ code: "chat_protected" });
    await banUser(h.db, mod, INDIE, otro.id);
    await expect(post(otro, INDIE)).rejects.toMatchObject({ code: "chat_banned" });
    await expect(post(otro)).resolves.toBeTruthy();
    expect((await listSanctioned(h.db, mod, INDIE)).map((s) => s.userId)).toEqual([otro.id]);
    await unbanUser(h.db, mod, INDIE, otro.id);
    await muteClient(h.db, mod, client(otro), 10, new Date(), INDIE);
    await expect(post(otro, INDIE)).rejects.toMatchObject({ code: "chat_muted" });
    await expect(post(otro, ELECTRO)).resolves.toBeTruthy();
    await muteClient(h.db, mod, client(otro), 0, new Date(), INDIE);
    await expect(post(otro, INDIE)).resolves.toBeTruthy();
  });

  it("solo un administrador expulsa de todas, y solo él lo deshace", async () => {
    const malo = await mk();
    await forbidden(banUser(h.db, jefe, INDIE, malo.id, { everywhere: true }));
    await banUser(h.db, admin, INDIE, malo.id, { everywhere: true });
    await expect(post(malo, ELECTRO)).rejects.toMatchObject({ code: "chat_banned" });
    await expect(unbanUser(h.db, mod, INDIE, malo.id)).rejects.toMatchObject({ code: "chat_protected" });
    await unbanUser(h.db, admin, INDIE, malo.id);
    await expect(post(malo, ELECTRO)).resolves.toBeTruthy();
  });

  it("máximo 3 jefes, y un jefe no puede con otro", async () => {
    const [jefe2, jefe3, nuevo] = [await mk(), await mk(), await mk()];
    await setRoomRole(h.db, admin, INDIE, jefe2.id, "boss");
    await setRoomRole(h.db, admin, INDIE, jefe3.id, "boss");
    await expect(setRoomRole(h.db, admin, INDIE, nuevo.id, "boss")).rejects.toMatchObject({ code: "room_boss_limit" });
    await setRoomRole(h.db, admin, INDIE, jefe.id, "boss"); // repetir a quien ya es jefe no cuenta doble
    await expect(banUser(h.db, jefe, INDIE, jefe2.id)).rejects.toMatchObject({ code: "chat_protected" });
    await forbidden(setRoomRole(h.db, jefe, INDIE, jefe2.id, null));
    await forbidden(setRoomRole(h.db, jefe, INDIE, jefe2.id, "speaker"));
    await setRoomRole(h.db, admin, INDIE, jefe3.id, null);
    await setRoomRole(h.db, admin, INDIE, nuevo.id, "boss");
    expect((await listTeam(h.db, jefe, INDIE)).filter((p) => p.role === "boss")).toHaveLength(3);
  });

  it("se puede nombrar por @usuario desde la ruta", async () => {
    const persona = await mk();
    await h.db.insert(spaceProfiles).values({ userId: persona.id, username: "nueva_voz", displayName: "Nueva Voz" });
    const run = (b: Record<string, unknown>) =>
      chatModerateHandler(h.db, jefe, new Request("http://localhost:3000/api/chat/moderate", { method: "POST", headers: { origin: "http://localhost:3000", "content-type": "application/json" }, body: JSON.stringify(b) }));
    expect((await run({ action: "role", username: "@Nueva_Voz", role: "speaker", room: "indie" })).status).toBe(200);
    expect((await chatPowers(h.db, persona, INDIE)).role).toBe("speaker");
    expect((await run({ action: "role", username: "nadie", role: "speaker", room: "indie" })).status).toBe(404);
    expect((await run({ action: "role", username: "nueva_voz", role: "speaker", room: "electronica" })).status).toBe(403);
  });

  it("los colores de rango se leen en el tema claro", () => {
    const css = readFileSync("src/ui/chat/roles.css", "utf8");
    const light = css.slice(css.indexOf('data-theme="light"'));
    for (const role of ["admin", "boss", "moderator", "speaker"]) {
      const color = new RegExp(`--role-${role}: (#[0-9a-f]{6})`).exec(light)?.[1];
      expect(color, role).toBeTruthy();
      expect(contrast(color!, "#e6e3da")).toBeGreaterThanOrEqual(4.5);
    }
  });
});
