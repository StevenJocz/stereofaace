import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbHandle } from "@/lib/db";
import type { Actor } from "@/lib/rbac";
import { users } from "@/db/schema";
import type { SessionUser } from "@/modules/users/auth";
import { subscriberCount } from "@/modules/chat/hub";
import { setRoomRole } from "@/modules/chat/moderation";
import { deleteMessage, postMessage, saveChatConfig } from "@/modules/chat/service";
import { chatStream } from "@/modules/chat/stream";
import { makeDb } from "./helpers";

let h: DbHandle;
let n = 0;
const mk = async (role: Actor["role"]): Promise<SessionUser> => {
  const name = `p${++n}`;
  const [u] = await h.db.insert(users).values({ email: `${name}@example.com`, name: `Persona ${n}`, role }).returning();
  return { id: u.id, role: u.role, email: u.email, name: u.name };
};
const post = (text: string) => postMessage(h.db, { clientId: "c1", nickname: "Ana", text });
let admin: SessionUser, oyente: SessionUser;
beforeAll(async () => {
  h = await makeDb();
  admin = await mk("admin");
  oyente = await mk("oyente");
  await saveChatConfig(h.db, admin, { enabled: true, requestsEnabled: true });
});
afterAll(() => h.close());

type Ev = { id?: number; event: string; data: Record<string, never> & { [k: string]: never } };
async function open(opts: { after?: number; user?: SessionUser | null; ip?: string } = {}) {
  const abort = new AbortController();
  const res = await chatStream(h.db, { after: opts.after, user: opts.user ?? null, ip: opts.ip ?? "1.1.1.1", signal: abort.signal });
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const next = async (): Promise<Ev> => {
    for (;;) {
      const end = buffer.indexOf("\n\n");
      if (end >= 0) {
        const block = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        const event = /^event: (.*)$/m.exec(block)?.[1];
        if (!event) continue; // comentarios
        const id = /^id: (\d+)$/m.exec(block)?.[1];
        return { event, data: JSON.parse(/^data: (.*)$/m.exec(block)![1]), ...(id && event === "hello" ? { id: Number(id) } : {}) } as Ev;
      }
      const { value, done } = await reader.read();
      if (done) throw new Error("cerrado");
      buffer += decoder.decode(value);
    }
  };
  return { res, next, close: () => abort.abort() };
}

describe("tiempo real", () => {
  it("entrega mensajes, borrados y cambios de rol a quien está conectado", async () => {
    const before = subscriberCount();
    const c = await open({ user: oyente });
    expect(c.res.headers.get("content-type")).toContain("text/event-stream");
    expect(c.res.headers.get("x-accel-buffering")).toBe("no");
    expect((await c.next()).event).toBe("hello");
    // Al entrar con cuenta, la sala recibe la bienvenida (también quien entró).
    expect(await c.next()).toMatchObject({ event: "welcome", data: { name: expect.any(String) } });
    const m = await post("en vivo");
    expect(await c.next()).toMatchObject({ event: "message", data: { body: "en vivo", mine: false } });
    await deleteMessage(h.db, admin, m.id);
    expect(await c.next()).toEqual({ event: "delete", data: { id: m.id } });
    await setRoomRole(h.db, admin, "00000000-0000-4000-8000-000000000001", oyente.id, "moderator");
    expect(await c.next()).toMatchObject({ event: "me", data: { me: { canModerate: true, blocked: null } } });
    await saveChatConfig(h.db, admin, { enabled: true, requestsEnabled: false });
    expect(await c.next()).toMatchObject({ event: "state", data: { config: { requestsEnabled: false }, speakersOnly: false } });
    expect(JSON.stringify(m)).not.toContain("clientId");
    c.close();
    expect(subscriberCount()).toBe(before);
  });

  it("al reconectar llegan todos los perdidos y los borrados", async () => {
    const seen = await post("visto");
    const doomed = await post("se borra estando fuera");
    // Cada sala conserva solo 100 mensajes: 80 perdidos caben junto a lo anterior.
    for (let i = 0; i < 80; i++) await post(`perdido ${i}`);
    await deleteMessage(h.db, admin, doomed.id);
    const c = await open({ after: seen.id });
    const hello = await c.next();
    const got = (hello.data.messages as unknown as { id: number; body: string }[]).filter((x) => x.body.startsWith("perdido"));
    expect(got).toHaveLength(80);
    expect(hello.data.removed).toContain(doomed.id);
    expect(hello.data.reset).toBe(false);
    c.close();
  });

  it("«hello» fija el cursor para reconectar sin huecos aunque no llegue ningún mensaje después", async () => {
    const last = await post("último");
    const c = await open();
    expect((await c.next()).id).toBe(last.id);
    c.close();
  });

  it("limita las conexiones por dirección", async () => {
    const opened = [];
    for (let i = 0; i < 10; i++) opened.push(await open({ ip: "9.9.9.9" }));
    const extra = await open({ ip: "9.9.9.9" });
    expect(extra.res.status).toBe(429);
    opened.forEach((c) => c.close());
    const again = await open({ ip: "9.9.9.9" });
    expect(again.res.status).toBe(200);
    again.close();
  });
});
