import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbHandle } from "@/lib/db";
import { users } from "@/db/schema";
import { SPAM_MAX_REPEATS } from "@/modules/chat/service";
import { chatIdentity, postMessage, saveChatConfig } from "@/modules/chat/service";
import { setRoomRole } from "@/modules/chat/moderation";
import type { SessionUser } from "@/modules/users/auth";
import { makeDb } from "./helpers";

const GENERAL = "00000000-0000-4000-8000-000000000001";
let h: DbHandle;
let admin: SessionUser;
let n = 0;
const mk = async (role: SessionUser["role"] = "oyente"): Promise<SessionUser> => {
  const name = `spam${++n}`;
  const [u] = await h.db.insert(users).values({ email: `${name}@example.com`, name, role }).returning();
  return { id: u.id, role: u.role, email: u.email, name };
};
const say = async (u: SessionUser, text: string, now: Date, roomId = GENERAL) => {
  const id = await chatIdentity(h.db, u);
  return postMessage(h.db, { roomId, clientId: id.clientId, nickname: id.nickname, userId: u.id, text }, now);
};
beforeAll(async () => {
  h = await makeDb();
  admin = await mk("admin");
  await saveChatConfig(h.db, admin, { enabled: true, requestsEnabled: true });
});
afterAll(() => h.close());

describe("anti-spam: el mismo mensaje repetido", () => {
  it("permite 5 veces el mismo mensaje y a la sexta silencia a la persona sin intervención del equipo", async () => {
    const u = await mk();
    const t0 = new Date("2026-12-11T10:00:00Z");
    for (let i = 0; i < SPAM_MAX_REPEATS; i++) await say(u, "compra ya", new Date(t0.getTime() + i * 1000));
    await expect(say(u, "compra ya", new Date(t0.getTime() + 6000))).rejects.toMatchObject({ code: "chat_muted" });
    // Queda silenciada: ya ni un mensaje distinto pasa.
    await expect(say(u, "otra cosa", new Date(t0.getTime() + 7000))).rejects.toMatchObject({ code: "chat_muted" });
  });

  it("el silencio termina solo pasado un rato", async () => {
    const u = await mk();
    const t0 = new Date("2026-12-11T11:00:00Z");
    for (let i = 0; i < SPAM_MAX_REPEATS; i++) await say(u, "oferta", new Date(t0.getTime() + i * 1000));
    await expect(say(u, "oferta", new Date(t0.getTime() + 6000))).rejects.toMatchObject({ code: "chat_muted" });
    await expect(say(u, "hola de nuevo", new Date(t0.getTime() + 60 * 60_000))).resolves.toMatchObject({ body: "hola de nuevo" });
  });

  it("mayúsculas, espacios y signos extra cuentan como el mismo mensaje", async () => {
    const u = await mk();
    const t0 = new Date("2026-12-11T12:00:00Z");
    const variants = ["Hola  mundo", "hola mundo!", "HOLA MUNDO", "hola   mundo...", "Hola mundo"];
    for (const [i, v] of variants.entries()) await say(u, v, new Date(t0.getTime() + i * 1000));
    await expect(say(u, "hola mundo", new Date(t0.getTime() + 6000))).rejects.toMatchObject({ code: "chat_muted" });
  });

  it("mensajes distintos o repetidos fuera de la ventana de tiempo no cuentan", async () => {
    const u = await mk();
    const t0 = new Date("2026-12-11T13:00:00Z");
    for (let i = 0; i < 10; i++) await say(u, `mensaje ${i}`, new Date(t0.getTime() + i * 1000));
    const v = await mk();
    for (let i = 0; i < SPAM_MAX_REPEATS; i++) await say(v, "igual", new Date(t0.getTime() + i * 1000));
    await expect(say(v, "igual", new Date(t0.getTime() + 30 * 60_000))).resolves.toMatchObject({ body: "igual" });
  });

  it("cada persona cuenta por su cuenta: repetir lo mismo entre varias no silencia a nadie", async () => {
    const [a, b] = [await mk(), await mk()];
    const t0 = new Date("2026-12-11T14:00:00Z");
    for (let i = 0; i < SPAM_MAX_REPEATS; i++) await say(a, "viva la radio", new Date(t0.getTime() + i * 1000));
    await expect(say(b, "viva la radio", new Date(t0.getTime() + 6000))).resolves.toMatchObject({ body: "viva la radio" });
  });

  it("el equipo (administración y moderación) no se silencia por repetir", async () => {
    const mod = await mk();
    await setRoomRole(h.db, admin, GENERAL, mod.id, "moderator");
    const t0 = new Date("2026-12-11T15:00:00Z");
    for (let i = 0; i < SPAM_MAX_REPEATS + 3; i++) await say(mod, "aviso", new Date(t0.getTime() + i * 1000));
    await expect(say(admin, "aviso", new Date(t0.getTime()))).resolves.toBeDefined();
  });
});
