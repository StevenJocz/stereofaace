import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbHandle } from "@/lib/db";
import { users } from "@/db/schema";
import { spaceProfiles, DEFAULT_PRIVACY } from "@/modules/spaces/schema";
import type { SessionUser } from "@/modules/users/auth";
import { saveChatConfig } from "@/modules/chat/service";
import { chatStream } from "@/modules/chat/stream";
import { makeDb } from "./helpers";

let h: DbHandle;
let n = 0;
const mk = async (opts: { showOnline?: boolean; name?: string } = {}): Promise<SessionUser> => {
  const name = opts.name ?? `bv${++n}`;
  const [u] = await h.db.insert(users).values({ email: `${name}@example.com`, name, role: "oyente" }).returning();
  if (opts.showOnline === false) await h.db.insert(spaceProfiles).values({ userId: u.id, username: `${name}_x`, displayName: name, status: "published", privacy: { ...DEFAULT_PRIVACY, showOnline: false } });
  return { id: u.id, role: u.role, email: u.email, name };
};

beforeAll(async () => {
  h = await makeDb();
  const [a] = await h.db.insert(users).values({ email: "adm@example.com", name: "Admin", role: "admin" }).returning();
  await saveChatConfig(h.db, { id: a.id, role: a.role, email: a.email, name: a.name } as SessionUser, { enabled: true, requestsEnabled: true });
});
afterAll(() => h.close());

async function open(room: string, user: SessionUser | null) {
  const abort = new AbortController();
  const res = await chatStream(h.db, { after: undefined, user, ip: `9.9.9.${++n}`, signal: abort.signal, room });
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  const s = {
    text: "",
    close: () => abort.abort(),
    async until(needle: string, ms = 3000) {
      while (!s.text.includes(needle)) {
        const chunk = await Promise.race([reader.read(), new Promise<never>((_, no) => setTimeout(() => no(new Error(`falta ${needle}`)), ms))]);
        if (chunk.done) throw new Error(`flujo cerrado sin ${needle}`);
        s.text += decoder.decode(chunk.value);
      }
    },
  };
  return s;
}
const settle = () => new Promise((r) => setTimeout(r, 300));

describe("bienvenida al entrar a una sala", () => {
  it("todos en la sala ven quién entró, y quien entra también", async () => {
    const [ana, beto] = [await mk({ name: "Ana" }), await mk({ name: "Beto" })];
    const a = await open("indie", ana);
    await a.until("event: hello");
    const b = await open("indie", beto);
    await a.until('"name":"Beto"');
    await b.until('"name":"Beto"');
    a.close();
    b.close();
  });

  it("no avisa en otra sala, ni por segunda pestaña, ni por visitantes sin cuenta", async () => {
    const [carla, dani] = [await mk({ name: "Carla" }), await mk({ name: "Dani" })];
    const general = await open("general", carla);
    await general.until("event: hello");
    const indie = await open("indie", dani);
    await indie.until("event: welcome");
    const segunda = await open("indie", dani);
    await segunda.until("event: hello");
    await open("indie", null);
    await settle();
    expect(general.text).not.toContain("event: welcome");
    expect(indie.text.match(/event: welcome/g)).toHaveLength(1);
    for (const s of [general, indie, segunda]) s.close();
  });

  it("respeta a quien se oculta de la lista de en línea", async () => {
    const [eli, oculto] = [await mk({ name: "Eli" }), await mk({ name: "Oculto", showOnline: false })];
    const watcher = await open("electronica", eli);
    await watcher.until("event: hello");
    await open("electronica", oculto);
    await settle();
    expect(watcher.text).not.toContain("Oculto");
    expect(watcher.text).not.toContain("event: welcome");
    watcher.close();
  });
});
