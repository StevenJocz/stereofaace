import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbHandle } from "@/lib/db";
import { users } from "@/db/schema";
import type { SessionUser } from "@/modules/users/auth";
import { createGuest } from "@/modules/chat/guests";
import { publicChatPost } from "@/modules/chat/http";
import { lobbyData } from "@/modules/chat/lobby";
import { setRoomRole } from "@/modules/chat/moderation";
import { countByRoom, join, MAX_ROOM_USERS } from "@/modules/chat/presence";
import { saveChatConfig } from "@/modules/chat/service";
import { chatStream } from "@/modules/chat/stream";
import { makeDb } from "./helpers";

const GENERAL = "00000000-0000-4000-8000-000000000001";
const INDIE = "00000000-0000-4000-8000-000000000003";
let h: DbHandle;
let n = 0;
let admin: SessionUser;
const mk = async (role: SessionUser["role"] = "oyente"): Promise<SessionUser> => {
  const name = `lim${++n}`;
  const [u] = await h.db.insert(users).values({ email: `${name}@example.com`, name, role }).returning();
  return { id: u.id, role: u.role, email: u.email, name };
};
const leaves: (() => void)[] = [];
const fill = (room: string, count: number) => {
  for (let i = 0; i < count; i++) leaves.push(join(room, `relleno-${room}-${i}`, null));
};
const firstEvent = async (user: SessionUser | null, room = "general") => {
  const abort = new AbortController();
  const res = await chatStream(h.db, { after: undefined, user, ip: `3.3.3.${++n}`, signal: abort.signal, room });
  const text = new TextDecoder().decode((await res.body!.getReader().read()).value);
  abort.abort();
  return /^event: (.*)$/m.exec(text)?.[1] ?? "";
};
beforeAll(async () => {
  h = await makeDb();
  admin = await mk("admin");
  await saveChatConfig(h.db, admin, { enabled: true, requestsEnabled: true });
});
afterAll(() => h.close());

describe("cada sala admite 100 personas", () => {
  it("el tope es 100", () => expect(MAX_ROOM_USERS).toBe(100));

  it("con 99 dentro todavía entra una persona más", async () => {
    fill(GENERAL, 99);
    expect(await firstEvent(await mk())).toBe("hello");
  });

  it("con 100 dentro, quien llega nuevo recibe «sala llena» y no cuenta como presente", async () => {
    leaves.push(join(GENERAL, "la-numero-100", null));
    expect(countByRoom().get(GENERAL)).toBe(100);
    expect(await firstEvent(await mk())).toBe("full");
    expect(countByRoom().get(GENERAL)).toBe(100);
  });

  it("quien ya está dentro puede reconectar (varias pestañas o corte de red)", async () => {
    const ana = await mk();
    const leave = join(GENERAL, ana.id, ana.id);
    expect(countByRoom().get(GENERAL)).toBe(101);
    expect(await firstEvent(ana)).toBe("hello");
    leave();
  });

  it("el equipo de la sala entra aunque esté llena", async () => {
    expect(await firstEvent(admin)).toBe("hello");
    const mod = await mk();
    await setRoomRole(h.db, admin, GENERAL, mod.id, "moderator");
    expect(await firstEvent(mod)).toBe("hello");
  });

  it("un invitado nuevo tampoco entra a una sala llena", async () => {
    const { guest } = await createGuest(h.db, "Visitante Lleno");
    const abort = new AbortController();
    const res = await chatStream(h.db, { after: undefined, user: null, guest, ip: "4.4.4.4", signal: abort.signal });
    expect(new TextDecoder().decode((await res.body!.getReader().read()).value)).toContain("event: full");
    abort.abort();
  });

  it("no se puede escribir en una sala llena sin estar dentro (403 room_full), ni siquiera sin abrir el flujo", async () => {
    const intruso = await mk();
    const r = await publicChatPost(h.db, { room: "general", text: "me cuelo" }, "6.6.6.6", intruso, null);
    expect(r.status).toBe(403);
    expect((await r.json()).code).toBe("room_full");
    const a = await publicChatPost(h.db, { room: "general", text: "soy admin" }, "6.6.6.7", admin, null);
    expect(a.status).toBe(201);
  });

  it("cada sala cuenta aparte: otra sala sigue abierta", async () => {
    expect(await firstEvent(await mk(), "indie")).toBe("hello");
    expect((await lobbyData(h.db, null)).rooms.find((r) => r.id === GENERAL)?.online).toBeGreaterThanOrEqual(100);
    void INDIE;
  });

  it("al salir alguien se libera un lugar", async () => {
    leaves.pop()!();
    expect(await firstEvent(await mk())).toBe("hello");
  });
});

afterAll(() => leaves.forEach((l) => l()));
