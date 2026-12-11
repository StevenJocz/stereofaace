import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbHandle } from "@/lib/db";
import { users } from "@/db/schema";
import type { SessionUser } from "@/modules/users/auth";
import { chatModerateHandler, publicChatGet } from "@/modules/chat/http";
import { createRequest, getSpeakersOnly, listMessages, listRemoved, postMessage, saveChatConfig, setSpeakersOnly } from "@/modules/chat/service";
import { createRoom, setRoomArchived } from "@/modules/chat/rooms";
import { chatStream } from "@/modules/chat/stream";
import { makeDb } from "./helpers";

const INDIE = "00000000-0000-4000-8000-000000000003";
let h: DbHandle;
let admin: SessionUser;
let n = 0;
const ana = { clientId: "ana", nickname: "Ana" };
beforeAll(async () => {
  h = await makeDb();
  const [u] = await h.db.insert(users).values({ email: "a@example.com", name: "Admin", role: "admin" }).returning();
  admin = { id: u.id, role: u.role, email: u.email, name: u.name };
  await saveChatConfig(h.db, admin, { enabled: true, requestsEnabled: true });
});
afterAll(() => h.close());

async function open(room: string | undefined, user: SessionUser | null = null) {
  const abort = new AbortController();
  const res = await chatStream(h.db, { after: undefined, user, ip: `3.3.3.${++n}`, signal: abort.signal, room });
  const reader = res.ok ? res.body!.getReader() : null;
  const decoder = new TextDecoder();
  const s = {
    status: res.status,
    text: "",
    close: () => abort.abort(),
    async until(needle: string) {
      while (!s.text.includes(needle)) {
        const chunk = await Promise.race([reader!.read(), new Promise<never>((_, no) => setTimeout(() => no(new Error(`falta ${needle}`)), 3000))]);
        if (chunk.done) throw new Error(`flujo cerrado sin ${needle}`);
        s.text += decoder.decode(chunk.value);
      }
    },
  };
  return s;
}

describe("cada sala por separado", () => {
  it("los mensajes no se cruzan", async () => {
    await postMessage(h.db, { ...ana, text: "solo indie", roomId: INDIE });
    expect((await listMessages(h.db, {})).messages).toHaveLength(0);
    expect((await listMessages(h.db, { roomId: INDIE })).messages.map((m) => m.body)).toEqual(["solo indie"]);
  });

  it("solo altavoces es de cada sala", async () => {
    await setSpeakersOnly(h.db, admin, true, INDIE);
    expect(await getSpeakersOnly(h.db, INDIE)).toBe(true);
    expect(await getSpeakersOnly(h.db)).toBe(false);
    await setSpeakersOnly(h.db, admin, false, INDIE);
  });

  it("los pedidos de canción no aparecen en ninguna sala, solo le llegan al DJ", async () => {
    await createRequest(h.db, { clientId: "p1", nickname: "Pide", title: "Tema" });
    expect((await listMessages(h.db, {})).messages.map((m) => m.kind)).not.toContain("request");
  });

  it("el flujo de una sala no recibe nada de otra, y borrar avisa en la sala del mensaje", async () => {
    const general = await open(undefined);
    const indie = await open("indie");
    await general.until("event: hello");
    await indie.until("event: hello");
    expect(indie.text).toContain("solo indie");
    expect(general.text).not.toContain("solo indie");
    const m = await postMessage(h.db, { ...ana, text: "otro de indie", roomId: INDIE });
    await indie.until("otro de indie");
    const res = await chatModerateHandler(h.db, admin, new Request("http://localhost:3000/api/chat/moderate", { method: "POST", headers: { origin: "http://localhost:3000", "content-type": "application/json" }, body: JSON.stringify({ action: "delete", messageId: m.id }) }));
    expect(res.status).toBe(200);
    await indie.until("event: delete");
    expect(await listRemoved(h.db, INDIE)).toContain(m.id);
    await postMessage(h.db, { ...ana, text: "marca general" });
    await general.until("marca general");
    expect(general.text).not.toContain("otro de indie");
    expect(general.text).not.toContain("event: delete");
    general.close();
    indie.close();
  });

  it("una sala privada pide cuenta; una inexistente no existe", async () => {
    await createRoom(h.db, admin, { title: "Privada", slug: "privada", frequency: "90.0", publicRead: false });
    expect((await publicChatGet(h.db, { after: null, user: null, room: "privada" })).status).toBe(401);
    expect((await publicChatGet(h.db, { after: null, user: admin, room: "privada" })).status).toBe(200);
    expect((await publicChatGet(h.db, { after: null, user: null, room: "nada" })).status).toBe(404);
    expect((await open("privada")).status).toBe(401);
    expect((await open("nada")).status).toBe(404);
  });

  it("al archivar la sala, quien estaba dentro deja de recibir", async () => {
    const room = await createRoom(h.db, admin, { title: "Breve", slug: "breve", frequency: "91.0" });
    const s = await open("breve");
    await s.until("event: hello");
    await setRoomArchived(h.db, admin, room.id, true);
    await s.until("event: gone");
    await expect(postMessage(h.db, { ...ana, text: "tarde", roomId: room.id })).rejects.toMatchObject({ code: "not_found" });
    await expect(s.until("tarde")).rejects.toThrow();
  });
});
