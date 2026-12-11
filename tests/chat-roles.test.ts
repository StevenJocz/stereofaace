import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbHandle } from "@/lib/db";
import type { Actor } from "@/lib/rbac";
import { roomMembers, users } from "@/db/schema";
import { GENERAL_ID } from "@/modules/chat/conversations";
import { chatPowers, userIdOfClient } from "@/modules/chat/roles";
import { makeDb } from "./helpers";

let h: DbHandle;
const mk = async (role: Actor["role"], n: string): Promise<Actor> => {
  const [u] = await h.db.insert(users).values({ email: `${n}@example.com`, name: n, role }).returning();
  return { id: u.id, role: u.role };
};
beforeAll(async () => {
  h = await makeDb();
});
afterAll(() => h.close());

const all = { canModerate: true, canAnnounce: true, assignable: ["boss", "moderator", "speaker"], canSpeakRestricted: true };
const none = { canModerate: false, canAnnounce: false, assignable: [], canSpeakRestricted: false };

describe("roles del chat", () => {
  it("los administradores de StereoFace lo pueden todo", async () => {
    expect(await chatPowers(h.db, await mk("admin", "adm"))).toEqual({ role: "admin", ...all });
    expect(await chatPowers(h.db, await mk("superadmin", "sup"))).toEqual({ role: "admin", ...all });
  });
  it("una cuenta sin nombramiento es miembro sin poderes", async () => {
    expect(await chatPowers(h.db, await mk("oyente", "oye"))).toEqual({ role: "member", ...none });
  });
  it("el moderador modera; el altavoz anuncia", async () => {
    const mod = await mk("oyente", "mod");
    const alt = await mk("oyente", "alt");
    await h.db.insert(roomMembers).values([{ conversationId: GENERAL_ID, userId: mod.id, role: "moderator" }, { conversationId: GENERAL_ID, userId: alt.id, role: "speaker" }]);
    expect(await chatPowers(h.db, mod)).toEqual({ role: "moderator", ...none, canModerate: true, canSpeakRestricted: true });
    expect(await chatPowers(h.db, alt)).toEqual({ role: "speaker", ...none, canAnnounce: true, canSpeakRestricted: true });
  });
  it("el locutor conserva la moderación del estudio", async () => {
    expect(await chatPowers(h.db, await mk("locutor", "loc"))).toEqual({ role: "member", ...none, canModerate: true, canSpeakRestricted: true });
  });
  it("recupera la cuenta a partir del identificador del chat", async () => {
    const u = await mk("oyente", "cli");
    expect(userIdOfClient("u" + u.id.replace(/-/g, ""))).toBe(u.id);
    expect(userIdOfClient("c5")).toBeNull();
  });
});
