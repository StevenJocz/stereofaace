import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbHandle } from "@/lib/db";
import type { Actor } from "@/lib/rbac";
import { spaceFollows, spaceProfiles, users } from "@/db/schema";
import type { SessionUser } from "@/modules/users/auth";
import { setRoomRole } from "@/modules/chat/moderation";
import { countByRoom, followedOnline, join, peopleIn } from "@/modules/chat/presence";
import { saveChatConfig } from "@/modules/chat/service";
import { chatStream } from "@/modules/chat/stream";
import { DEFAULT_PRIVACY } from "@/modules/spaces/schema";
import { makeDb } from "./helpers";

const ELECTRO = "00000000-0000-4000-8000-000000000002";
const INDIE = "00000000-0000-4000-8000-000000000003";
let h: DbHandle;
let n = 0;
const mk = async (opts: { role?: Actor["role"]; status?: string; showOnline?: boolean } = {}): Promise<SessionUser> => {
  const name = `v${++n}`;
  const [u] = await h.db.insert(users).values({ email: `${name}@example.com`, name, role: opts.role ?? "oyente" }).returning();
  if (opts.status) await h.db.insert(spaceProfiles).values({ userId: u.id, username: name + "_x", displayName: `Persona ${n}`, status: opts.status, privacy: { ...DEFAULT_PRIVACY, showOnline: opts.showOnline ?? true } });
  return { id: u.id, role: u.role, email: u.email, name };
};
beforeAll(async () => {
  h = await makeDb();
});
afterAll(() => h.close());

describe("presencia", () => {
  it("cuenta a cada persona una vez por sala, aunque tenga dos ventanas", () => {
    const a = join(ELECTRO, "k1", null);
    const b = join(ELECTRO, "k1", null);
    expect(countByRoom().get(ELECTRO)).toBe(1);
    a();
    a(); // salir dos veces no resta de más
    expect(countByRoom().get(ELECTRO)).toBe(1);
    b();
    expect(countByRoom().get(ELECTRO) ?? 0).toBe(0);
  });

  it("muestra a cada quien lo que su Space permite, sin ids de cuenta", async () => {
    const [publicada, borrador, oculta, desactivada, equipo] = [await mk({ status: "published" }), await mk({ status: "draft" }), await mk({ status: "published", showOnline: false }), await mk({ status: "disabled" }), await mk({ role: "admin" })];
    await setRoomRole(h.db, equipo, INDIE, publicada.id, "boss");
    const leave = [publicada, borrador, oculta, desactivada, equipo].map((u) => join(INDIE, u.id, u.id));
    const people = await peopleIn(h.db, INDIE, null);
    expect(countByRoom().get(INDIE)).toBe(5);
    expect(people.map((p) => p.nickname).sort()).toEqual(["Persona 1", "Persona 2", equipo.name].sort());
    expect(people[0]).toMatchObject({ role: "admin" });
    expect(people.find((p) => p.nickname === "Persona 1")).toMatchObject({ username: "v1_x", role: "boss" });
    expect(people.find((p) => p.nickname === "Persona 2")).toMatchObject({ username: null, avatarUrl: null });
    for (const u of [publicada, borrador, equipo]) expect(JSON.stringify(people)).not.toContain(u.id);
    leave.forEach((l) => l());
  });

  it("«a quienes sigues» solo incluye a quienes sigo y quieren verse", async () => {
    const [yo, seguida, ajena, oculta] = [await mk({ status: "published" }), await mk({ status: "published" }), await mk({ status: "published" }), await mk({ status: "published", showOnline: false })];
    await h.db.insert(spaceFollows).values([{ followerId: yo.id, followedId: seguida.id }, { followerId: yo.id, followedId: oculta.id }]);
    const leave = [seguida, ajena, oculta].map((u) => join(INDIE, u.id, u.id));
    expect((await followedOnline(h.db, yo.id)).map((p) => p.username)).toEqual([`${seguida.name}_x`]);
    leave.forEach((l) => l());
    expect(await followedOnline(h.db, yo.id)).toEqual([]);
  });

  it("abrir y cerrar el flujo de una sala entra y sale", async () => {
    const admin = await mk({ role: "admin" });
    await saveChatConfig(h.db, admin, { enabled: true, requestsEnabled: true });
    const abort = new AbortController();
    await chatStream(h.db, { after: undefined, user: admin, ip: "4.4.4.4", signal: abort.signal, room: "indie" });
    expect(countByRoom().get(INDIE)).toBe(1);
    abort.abort();
    expect(countByRoom().get(INDIE) ?? 0).toBe(0);
  });
});
