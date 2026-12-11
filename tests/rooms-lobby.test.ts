import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbHandle } from "@/lib/db";
import type { Actor } from "@/lib/rbac";
import { spaceProfiles, users } from "@/db/schema";
import type { SessionUser } from "@/modules/users/auth";
import { chatModerateHandler } from "@/modules/chat/http";
import { lobbyData } from "@/modules/chat/lobby";
import { listTeam, setRoomRole } from "@/modules/chat/moderation";
import { createRoom } from "@/modules/chat/rooms";
import { saveChatConfig } from "@/modules/chat/service";
import { chatStream } from "@/modules/chat/stream";
import { makeDb } from "./helpers";

const INDIE = "00000000-0000-4000-8000-000000000003";
let h: DbHandle;
const mk = async (username: string, role: Actor["role"] = "oyente"): Promise<SessionUser> => {
  const [u] = await h.db.insert(users).values({ email: `${username}@example.com`, name: username, role }).returning();
  await h.db.insert(spaceProfiles).values({ userId: u.id, username, displayName: username, status: "published" });
  return { id: u.id, role: u.role, email: u.email, name: username };
};
let admin: SessionUser, ana: SessionUser, luis: SessionUser;
beforeAll(async () => {
  h = await makeDb();
  [admin, ana, luis] = [await mk("jefatura", "admin"), await mk("ana"), await mk("luis")];
  await saveChatConfig(h.db, admin, { enabled: true, requestsEnabled: true });
  await createRoom(h.db, admin, { title: "Socios", slug: "socios", frequency: "99.9", publicRead: false });
});
afterAll(() => h.close());

function open(user: SessionUser, ip: string) {
  const abort = new AbortController();
  let text = "";
  const ready = chatStream(h.db, { after: undefined, user, ip, room: "indie", signal: abort.signal }).then((res) => res.body!.getReader());
  const decoder = new TextDecoder();
  return {
    close: () => abort.abort(),
    text: () => text,
    async until(needle: string) {
      const reader = await ready;
      while (!text.includes(needle)) {
        const chunk = await Promise.race([reader.read(), new Promise<never>((_, no) => setTimeout(() => no(new Error(`sin «${needle}»`)), 8000))]);
        text += decoder.decode(chunk.value);
      }
    },
  };
}

describe("lobby", () => {
  it("sin sesión no aparecen las salas privadas; sin conexiones hay cero y no salen ids de cuenta", async () => {
    const anon = await lobbyData(h.db, null);
    expect(anon.rooms.map((r) => r.slug)).toEqual(["general", "electronica", "indie"]);
    expect(anon.rooms.every((r) => r.online === 0)).toBe(true);
    expect(anon).toMatchObject({ following: [], enabled: true, signedIn: false });
    const mine = await lobbyData(h.db, ana.id);
    expect(mine.rooms.map((r) => r.slug)).toContain("socios");
    expect(JSON.stringify(mine)).not.toContain(ana.id);
  });

  it("la sala avisa en vivo quién está conectado, sin ids", async () => {
    const first = open(ana, "7.0.0.1");
    await first.until("event: hello");
    expect(first.text()).toContain('"online":1');
    const second = open(luis, "7.0.0.2");
    await second.until("event: hello");
    expect((await lobbyData(h.db, null)).rooms.find((r) => r.slug === "indie")!.online).toBe(2);
    await first.until("event: presence");
    await first.until('"nickname":"luis"');
    expect(first.text()).not.toContain(luis.id);
    first.close();
    second.close();
  }, 15_000);

  it("el jefe quita el rango desde la lista del equipo", async () => {
    await setRoomRole(h.db, admin, INDIE, ana.id, "boss");
    await setRoomRole(h.db, ana, INDIE, luis.id, "moderator");
    const res = await chatModerateHandler(
      h.db,
      ana,
      new Request("http://localhost:3000/api/chat/moderate", { method: "POST", headers: { origin: "http://localhost:3000", "content-type": "application/json" }, body: JSON.stringify({ action: "role", role: null, userId: luis.id, room: "indie" }) }),
    );
    expect(res.status).toBe(200);
    expect((await listTeam(h.db, admin, INDIE)).map((p) => p.username)).toEqual(["ana"]);
  });
});
