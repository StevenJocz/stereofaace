import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, isNotNull } from "drizzle-orm";
import type { DbHandle } from "@/lib/db";
import { users } from "@/db/schema";
import { createGuest } from "@/modules/chat/guests";
import { publicChatPost } from "@/modules/chat/http";
import { ipHash, purgeIps } from "@/modules/chat/ip-mutes";
import { setRoomRole } from "@/modules/chat/moderation";
import { messages } from "@/modules/chat/schema";
import { listMessages, messageAuthor, muteClient, saveChatConfig } from "@/modules/chat/service";
import type { SessionUser } from "@/modules/users/auth";
import { makeDb } from "./helpers";

const GENERAL = "00000000-0000-4000-8000-000000000001";
let h: DbHandle;
let admin: SessionUser, mod: SessionUser, staffOnSameIp: SessionUser;
let n = 0;
const mk = async (role: SessionUser["role"] = "oyente"): Promise<SessionUser> => {
  const name = `ip${++n}`;
  const [u] = await h.db.insert(users).values({ email: `${name}@example.com`, name, role }).returning();
  return { id: u.id, role: u.role, email: u.email, name };
};
beforeAll(async () => {
  h = await makeDb();
  [admin, mod, staffOnSameIp] = [await mk("admin"), await mk(), await mk()];
  await saveChatConfig(h.db, admin, { enabled: true, requestsEnabled: true });
  await setRoomRole(h.db, admin, GENERAL, mod.id, "moderator");
  await setRoomRole(h.db, admin, GENERAL, staffOnSameIp.id, "moderator");
});
afterAll(() => h.close());

const guestPost = async (name: string, ip: string, text = "hola") => {
  const { guest } = await createGuest(h.db, name);
  return { guest, res: await publicChatPost(h.db, { room: "general", text }, ip, null, guest) };
};
const lastId = async () => (await listMessages(h.db, { roomId: GENERAL })).messages.at(-1)!.id;

describe("silencio por conexión (IP)", () => {
  it("guarda solo un hash de la IP y nunca lo muestra", async () => {
    const { res } = await guestPost("Hashed Uno", "10.0.0.1");
    expect(res.status).toBe(201);
    expect(JSON.stringify(await listMessages(h.db, { roomId: GENERAL }))).not.toMatch(/10\.0\.0\.1|ip_?hash/i);
    const [row] = await h.db.select({ ip: messages.ipHash }).from(messages).orderBy(messages.seq).limit(1);
    expect(row.ip).toBe(ipHash("10.0.0.1"));
    expect(row.ip).not.toContain("10.0.0.1");
  });

  it("el equipo silencia una hora y quien recarga o cambia de nombre sigue silenciado", async () => {
    const t0 = new Date();
    const { guest } = await guestPost("Alborotador", "10.0.0.2", "mensaje 1");
    const a = await messageAuthor(h.db, await lastId());
    await muteClient(h.db, mod, a.clientId, 60, t0, a.roomId, a.ipHash);
    // el mismo invitado
    const { postMessage } = await import("@/modules/chat/service");
    await expect(postMessage(h.db, { clientId: guest.clientId, nickname: guest.nickname, text: "otra vez", ipHash: ipHash("10.0.0.2") })).rejects.toMatchObject({ code: "chat_muted" });
    // otro nombre nuevo, misma conexión
    expect((await guestPost("Alborotador Dos", "10.0.0.2")).res.status).toBe(403);
    // otra conexión
    expect((await guestPost("Persona Distinta", "10.0.0.3")).res.status).toBe(201);
  });

  it("también vale para una cuenta que entra desde la misma conexión", async () => {
    const { guest } = await guestPost("Quien Habla", "10.0.0.4", "uno");
    const a = await messageAuthor(h.db, await lastId());
    await muteClient(h.db, admin, a.clientId, 60, new Date(), a.roomId, a.ipHash);
    const oyente = await mk();
    expect((await publicChatPost(h.db, { room: "general", text: "hola" }, "10.0.0.4", oyente, null)).status).toBe(403);
    void guest;
  });

  it("dura como mucho una hora aunque se pida más, y el resto del silencio sigue en la cuenta", async () => {
    const t0 = new Date("2031-05-01T10:00:00Z");
    const { guest } = await createGuest(h.db, "Largo Plazo", t0);
    const first = await publicChatPost(h.db, { room: "general", text: "x" }, "10.0.0.5", null, guest);
    expect(first.status).toBe(201);
    const a = await messageAuthor(h.db, await lastId());
    await muteClient(h.db, mod, a.clientId, 1440, t0, a.roomId, a.ipHash);
    // otro invitado en esa conexión, 61 minutos después: ya puede
    const later = new Date(t0.getTime() + 61 * 60_000);
    const { guest: other } = await createGuest(h.db, "Otro Despues", later);
    const { postMessage } = await import("@/modules/chat/service");
    await expect(postMessage(h.db, { clientId: other.clientId, nickname: other.nickname, text: "ya", ipHash: ipHash("10.0.0.5") }, later)).resolves.toBeTruthy();
    // pero el invitado silenciado sigue por 24 h
    await expect(postMessage(h.db, { clientId: guest.clientId, nickname: guest.nickname, text: "no", ipHash: ipHash("10.0.0.99") }, later)).rejects.toMatchObject({ code: "chat_muted" });
  });

  it("el equipo no queda silenciado por compartir conexión", async () => {
    await guestPost("Vecino Molesto", "10.0.0.6", "hola");
    const a = await messageAuthor(h.db, await lastId());
    await muteClient(h.db, admin, a.clientId, 60, new Date(), a.roomId, a.ipHash);
    expect((await publicChatPost(h.db, { room: "general", text: "soy moderador" }, "10.0.0.6", staffOnSameIp, null)).status).toBe(201);
  });

  it("levantar el silencio libera también la conexión", async () => {
    const { guest } = await guestPost("Perdonado", "10.0.0.7", "uno");
    const a = await messageAuthor(h.db, await lastId());
    await muteClient(h.db, mod, a.clientId, 60, new Date(), a.roomId, a.ipHash);
    expect((await guestPost("Perdonado Dos", "10.0.0.7")).res.status).toBe(403);
    await muteClient(h.db, mod, a.clientId, 0, new Date(), a.roomId, a.ipHash);
    expect((await guestPost("Perdonado Tres", "10.0.0.7")).res.status).toBe(201);
    void guest;
  });

  it("las IP guardadas en mensajes se borran a las 24 horas", async () => {
    const old = new Date(Date.now() - 25 * 3600_000);
    const { postMessage } = await import("@/modules/chat/service");
    const { guest } = await createGuest(h.db, "Mensaje Viejo", old);
    await postMessage(h.db, { clientId: guest.clientId, nickname: guest.nickname, text: "viejo", ipHash: ipHash("10.0.0.8") }, old);
    await purgeIps(h.db, new Date());
    const left = await h.db.select({ s: messages.seq }).from(messages).where(isNotNull(messages.ipHash)).then((r) => r.length);
    const [viejo] = await h.db.select({ ip: messages.ipHash }).from(messages).where(eq(messages.body, "viejo"));
    expect(viejo.ip).toBeNull();
    expect(left).toBeGreaterThan(0);
  });
});
