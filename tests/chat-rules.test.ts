import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbHandle } from "@/lib/db";
import { ForbiddenError, type Actor } from "@/lib/rbac";
import { chatMembers, roomMembers, users } from "@/db/schema";
import { createRequest, getSpeakersOnly, listMessages, postMessage, saveChatConfig, setSpeakersOnly } from "@/modules/chat/service";
import { makeDb } from "./helpers";

let h: DbHandle;
let locutor: Actor, moderador: Actor, altavoz: Actor, oyente: Actor;
const mk = async (role: Actor["role"], n: string): Promise<Actor> => {
  const [u] = await h.db.insert(users).values({ email: `${n}@example.com`, name: n, role }).returning();
  return { id: u.id, role: u.role };
};
const client = (u: Actor) => "u" + u.id.replace(/-/g, "");
const post = (u: Actor, extra: { text: string; announce?: boolean }) => postMessage(h.db, { clientId: client(u), userId: u.id, nickname: "Ana", ...extra });

beforeAll(async () => {
  h = await makeDb();
  locutor = await mk("locutor", "loc");
  moderador = await mk("oyente", "mod");
  altavoz = await mk("oyente", "alt");
  oyente = await mk("oyente", "oye");
  await h.db.insert(roomMembers).values([{ conversationId: "00000000-0000-4000-8000-000000000001", userId: moderador.id, role: "moderator" }, { conversationId: "00000000-0000-4000-8000-000000000001", userId: altavoz.id, role: "speaker" }]);
  await saveChatConfig(h.db, locutor, { enabled: true, requestsEnabled: true });
});
afterAll(() => h.close());

describe("solo altavoces", () => {
  it("un miembro no escribe; altavoz y locutor sí; el pedido del miembro no publica tarjeta", async () => {
    await setSpeakersOnly(h.db, moderador, true);
    expect(await getSpeakersOnly(h.db)).toBe(true);
    await expect(post(oyente, { text: "hola" })).rejects.toMatchObject({ code: "chat_restricted" });
    expect((await post(altavoz, { text: "hola" })).role).toBe("speaker");
    await post(locutor, { text: "al aire" });
    const before = (await listMessages(h.db, {})).messages.length;
    await createRequest(h.db, { clientId: client(oyente), nickname: "Ana", title: "Strobe" });
    expect((await listMessages(h.db, {})).messages.length).toBe(before);
    await expect(setSpeakersOnly(h.db, oyente, false)).rejects.toBeInstanceOf(ForbiddenError);
    await setSpeakersOnly(h.db, moderador, false);
    expect((await post(oyente, { text: "ya" })).role).toBeNull();
  });
});

describe("anuncios", () => {
  it("el altavoz anuncia y un miembro no", async () => {
    expect((await post(altavoz, { text: "hoy a las 8", announce: true })).kind).toBe("announcement");
    await expect(post(oyente, { text: "x1", announce: true })).rejects.toMatchObject({ code: "chat_forbidden" });
  });
});

describe("expulsados", () => {
  it("no escriben ni piden canciones", async () => {
    const fuera = await mk("oyente", "fue");
    await h.db.insert(chatMembers).values({ userId: fuera.id, bannedAt: new Date() });
    await expect(post(fuera, { text: "x2" })).rejects.toMatchObject({ code: "chat_banned" });
    await expect(createRequest(h.db, { clientId: client(fuera), nickname: "Ana", title: "Opus" })).rejects.toMatchObject({ code: "chat_banned" });
  });
});
