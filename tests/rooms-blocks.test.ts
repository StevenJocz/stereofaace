import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbHandle } from "@/lib/db";
import type { Actor } from "@/lib/rbac";
import { spaceFollows, spaceGenreOptions, spaceProfileGenres, spaceProfiles, users } from "@/db/schema";
import type { SessionUser } from "@/modules/users/auth";
import { block, listBlocked, unblock } from "@/modules/chat/blocks";
import { profileCard } from "@/modules/chat/cards";
import { join, peopleIn } from "@/modules/chat/presence";
import { blocksHandler, profileHandler } from "@/modules/chat/rooms-http";
import { listMessages, postMessage, saveChatConfig } from "@/modules/chat/service";
import { chatStream } from "@/modules/chat/stream";
import { follow, isFollowing } from "@/modules/spaces/follows";
import { makeDb } from "./helpers";

const GENERAL = "00000000-0000-4000-8000-000000000001";
let h: DbHandle;
let n = 0;
const mk = async (username: string, opts: { role?: Actor["role"]; status?: string } = {}): Promise<SessionUser> => {
  const [u] = await h.db.insert(users).values({ email: `${username}@example.com`, name: username, role: opts.role ?? "oyente" }).returning();
  await h.db.insert(spaceProfiles).values({ userId: u.id, username, displayName: username, status: opts.status ?? "published" });
  return { id: u.id, role: u.role, email: u.email, name: username };
};
const say = (u: SessionUser, text: string, announce = false) =>
  postMessage(h.db, { clientId: "u" + u.id.replace(/-/g, ""), userId: u.id, nickname: u.name, text, announce }, new Date(Date.now() + ++n));

let ana: SessionUser, bob: SessionUser, luis: SessionUser, jefa: SessionUser, borrador: SessionUser;
beforeAll(async () => {
  h = await makeDb();
  [ana, bob, luis] = [await mk("ana"), await mk("bob"), await mk("luis")];
  jefa = await mk("jefa", { role: "admin" });
  borrador = await mk("borrador", { status: "draft" });
  await saveChatConfig(h.db, jefa, { enabled: true, requestsEnabled: true });
});
afterAll(() => h.close());

const bodies = async (viewerId?: string) => (await listMessages(h.db, { viewerId })).messages.map((m) => m.body);

describe("bloquear", () => {
  it("oculta sus mensajes solo para quien bloquea, rompe el seguimiento e impide volver a seguir", async () => {
    await h.db.insert(spaceFollows).values([{ followerId: ana.id, followedId: bob.id }, { followerId: bob.id, followedId: ana.id }]);
    const m = await say(bob, "de bob");
    await block(h.db, ana.id, { message: m.id });
    await block(h.db, ana.id, { username: "bob" }); // repetir no duplica
    expect(await bodies(ana.id)).toEqual([]);
    expect(await bodies(luis.id)).toEqual(["de bob"]);
    expect(await bodies()).toEqual(["de bob"]);
    expect(await isFollowing(h.db, ana.id, bob.id)).toBe(false);
    expect(await isFollowing(h.db, bob.id, ana.id)).toBe(false);
    await expect(follow(h.db, bob.id, "ana")).rejects.toMatchObject({ code: "not_found" });
    const list = await listBlocked(h.db, ana.id);
    expect(list.map((b) => b.nickname)).toEqual(["bob"]);
    expect(JSON.stringify(list)).not.toContain(bob.id);
    await unblock(h.db, luis.id, list[0].id); // lo ajeno no se toca
    expect(await listBlocked(h.db, ana.id)).toHaveLength(1);
    await unblock(h.db, ana.id, list[0].id);
    expect(await bodies(ana.id)).toEqual(["de bob"]);
  });

  it("no me bloqueo a mí, y los anuncios se ven igual", async () => {
    await expect(block(h.db, ana.id, { username: "ana" })).rejects.toMatchObject({ code: "self_block" });
    await block(h.db, ana.id, { username: "jefa" });
    await say(jefa, "anuncio de jefa", true);
    await say(jefa, "charla de jefa");
    expect(await bodies(ana.id)).toContain("anuncio de jefa");
    expect(await bodies(ana.id)).not.toContain("charla de jefa");
    const leave = join(GENERAL, jefa.id, jefa.id);
    expect(await peopleIn(h.db, GENERAL, ana.id)).toEqual([]);
    expect(await peopleIn(h.db, GENERAL, luis.id)).toHaveLength(1);
    leave();
  });

  it("el flujo en vivo respeta el bloqueo, también el hecho con la sala abierta", async () => {
    const abort = new AbortController();
    const res = await chatStream(h.db, { after: undefined, user: luis, ip: "5.5.5.5", signal: abort.signal });
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let text = "";
    const until = async (needle: () => boolean) => {
      while (!needle()) {
        const chunk = await Promise.race([reader.read(), new Promise<never>((_, no) => setTimeout(() => no(new Error("sin respuesta")), 3000))]);
        text += decoder.decode(chunk.value);
      }
    };
    await until(() => text.includes("event: hello"));
    await block(h.db, luis.id, { username: "bob" });
    await until(() => text.split("event: hello").length === 3);
    const again = text.slice(text.lastIndexOf("event: hello"));
    expect(again).toContain('"reset":true');
    expect(again).not.toContain("de bob");
    await say(bob, "bob en vivo");
    await say(ana, "ana en vivo");
    await until(() => text.includes("ana en vivo"));
    expect(text).not.toContain("bob en vivo");
    abort.abort();
  });
});

describe("ficha", () => {
  it("de un Space publicado trae géneros y enlace; de un borrador, solo el nombre", async () => {
    const [genre] = await h.db.insert(spaceGenreOptions).values({ slug: "dub-test", name: "Dub" }).returning();
    await h.db.insert(spaceProfileGenres).values({ userId: ana.id, genreId: genre.id });
    const m = await say(ana, "hola");
    const card = await profileCard(h.db, luis.id, { message: m.id });
    expect(card).toMatchObject({ nickname: "ana", username: "ana", genres: ["Dub"], following: false });
    expect(JSON.stringify(card)).not.toContain(ana.id);
    expect(await profileCard(h.db, null, { message: (await say(borrador, "soy borrador")).id })).toMatchObject({ nickname: "borrador", username: null, avatarUrl: null, genres: [] });
    await expect(profileCard(h.db, null, { username: "borrador" })).rejects.toMatchObject({ code: "not_found" });
  });

  it("las rutas exigen cuenta y origen propio para bloquear", async () => {
    const req = (method: string, body?: unknown, origin = "http://localhost:3000") =>
      new Request("http://localhost:3000/api/rooms/blocks", { method, headers: { origin, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    expect((await blocksHandler(h.db, null, req("POST", { username: "bob" }))).status).toBe(401);
    expect((await blocksHandler(h.db, ana, req("POST", { username: "bob" }, "http://malo.example"))).status).toBe(403);
    expect((await blocksHandler(h.db, ana, req("POST", { username: "bob" }))).status).toBe(200);
    expect((await blocksHandler(h.db, ana, req("GET"))).status).toBe(200);
    expect((await profileHandler(h.db, null, new Request("http://localhost:3000/api/rooms/profile?username=ana"))).status).toBe(200);
    expect((await profileHandler(h.db, null, new Request("http://localhost:3000/api/rooms/profile?username=nadie"))).status).toBe(404);
  });
});
