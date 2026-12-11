import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { DbHandle } from "@/lib/db";
import { resetRateLimits } from "@/lib/rate-limit";
import { ForbiddenError, type Actor } from "@/lib/rbac";
import { auditLogs, roomMembers, users } from "@/db/schema";
import type { SessionUser } from "@/modules/users/auth";
import { chatModerateHandler } from "@/modules/chat/http";
import { banUser, listSanctioned, setRoomRole, unbanUser } from "@/modules/chat/moderation";
import { GENERAL_ID } from "@/modules/chat/conversations";
import { chatPowers } from "@/modules/chat/roles";
import { deleteMessage, listMessages, muteClient, postMessage, saveChatConfig } from "@/modules/chat/service";
import { makeDb } from "./helpers";

let h: DbHandle;
let n = 0;
const mk = async (role: Actor["role"], chatRole?: "moderator" | "speaker"): Promise<SessionUser> => {
  const name = `p${++n}`;
  const [u] = await h.db.insert(users).values({ email: `${name}@example.com`, name, role }).returning();
  if (chatRole) await h.db.insert(roomMembers).values({ conversationId: GENERAL_ID, userId: u.id, role: chatRole });
  return { id: u.id, role: u.role, email: u.email, name };
};
const client = (u: Actor) => "u" + u.id.replace(/-/g, "");
const post = (u: SessionUser, text: string) => postMessage(h.db, { clientId: client(u), userId: u.id, nickname: u.name.padEnd(2, "x"), text });
const req = (body: unknown, origin: string | null = "http://localhost:3000") =>
  new Request("http://localhost:3000/api/chat/moderate", { method: "POST", headers: { "content-type": "application/json", ...(origin ? { origin } : {}) }, body: JSON.stringify(body) });

let admin: SessionUser, moderador: SessionUser, moderador2: SessionUser, locutor: SessionUser, oyente: SessionUser, otro: SessionUser;
beforeAll(async () => {
  h = await makeDb();
  admin = await mk("admin");
  moderador = await mk("oyente", "moderator");
  moderador2 = await mk("oyente", "moderator");
  locutor = await mk("locutor");
  oyente = await mk("oyente");
  otro = await mk("oyente");
  await saveChatConfig(h.db, locutor, { enabled: true, requestsEnabled: true });
});
afterAll(() => h.close());
beforeEach(() => resetRateLimits());

describe("permisos de moderación", () => {
  it("un miembro no modera y un moderador no nombra", async () => {
    await expect(banUser(h.db, oyente, GENERAL_ID, otro.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setRoomRole(h.db, moderador, GENERAL_ID, otro.id, "speaker")).rejects.toBeInstanceOf(ForbiddenError);
    const m = await post(otro, "hola");
    await expect(deleteMessage(h.db, oyente, m.id)).rejects.toBeInstanceOf(ForbiddenError);
  });
  it("nadie sanciona a un administrador y solo un administrador sanciona a un moderador", async () => {
    await expect(banUser(h.db, moderador, GENERAL_ID, admin.id)).rejects.toMatchObject({ code: "chat_protected" });
    await expect(muteClient(h.db, locutor, client(admin), 10)).rejects.toMatchObject({ code: "chat_protected" });
    await expect(banUser(h.db, moderador, GENERAL_ID, moderador2.id)).rejects.toMatchObject({ code: "chat_protected" });
    await expect(banUser(h.db, moderador, GENERAL_ID, locutor.id)).rejects.toMatchObject({ code: "chat_protected" });
  });
  it("un moderador expulsado pierde sus poderes hasta que lo readmiten", async () => {
    await banUser(h.db, admin, GENERAL_ID, moderador2.id);
    expect((await chatPowers(h.db, moderador2)).canModerate).toBe(false);
    expect((await listSanctioned(h.db, moderador)).map((s) => [s.userId, s.banned])).toContainEqual([moderador2.id, true]);
    await unbanUser(h.db, admin, GENERAL_ID, moderador2.id);
    expect((await chatPowers(h.db, moderador2)).canModerate).toBe(true);
  });
  it("el administrador nombra y todo queda auditado", async () => {
    await setRoomRole(h.db, admin, GENERAL_ID, otro.id, "speaker");
    expect((await chatPowers(h.db, otro)).role).toBe("speaker");
    await setRoomRole(h.db, admin, GENERAL_ID, otro.id, null);
    expect((await chatPowers(h.db, otro)).role).toBe("member");
    expect((await h.db.select().from(auditLogs)).map((a) => a.action)).toEqual(expect.arrayContaining(["chat.ban", "chat.unban", "chat.role"]));
  });
});

describe("ruta de moderación", () => {
  it("exige sesión, origen propio y permiso", async () => {
    const m = await post(oyente, "feo");
    const body = { action: "delete", messageId: m.id };
    expect((await chatModerateHandler(h.db, null, req(body))).status).toBe(401);
    expect((await chatModerateHandler(h.db, moderador, req(body, null))).status).toBe(403);
    expect((await chatModerateHandler(h.db, oyente, req(body))).status).toBe(403);
    expect((await listMessages(h.db, {})).messages.some((x) => x.id === m.id)).toBe(true);
  });
  it("borra, silencia, expulsa y nombra a partir del mensaje, sin revelar identificadores", async () => {
    const victima = await mk("oyente");
    const m = await post(victima, "spam spam");
    const run = (b: Record<string, unknown>) => chatModerateHandler(h.db, admin, req(b));
    expect((await run({ action: "role", messageId: m.id, role: "moderator" })).status).toBe(200);
    expect((await chatPowers(h.db, victima)).role).toBe("moderator");
    expect((await run({ action: "mute", messageId: m.id, minutes: 10 })).status).toBe(200);
    await expect(post(victima, "otra")).rejects.toMatchObject({ code: "chat_muted" });
    expect((await run({ action: "unmute", userId: victima.id })).status).toBe(200);
    expect((await run({ action: "ban", messageId: m.id })).status).toBe(200);
    await expect(post(victima, "otra")).rejects.toMatchObject({ code: "chat_banned" });
    const list = await chatModerateHandler(h.db, admin, new Request("http://localhost:3000/api/chat/moderate"));
    const text = await list.text();
    expect(text).toContain(victima.id);
    expect(text).not.toContain("clientId");
    expect((await run({ action: "unban", userId: victima.id })).status).toBe(200);
    expect((await run({ action: "speakersOnly", value: false })).status).toBe(200);
    expect((await run({ action: "delete", messageId: m.id })).status).toBe(200);
    expect((await listMessages(h.db, {})).messages.some((x) => x.id === m.id)).toBe(false);
    expect((await run({ action: "nada" })).status).toBe(400);
  });
});
