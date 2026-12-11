import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { DbHandle } from "@/lib/db";
import { users } from "@/db/schema";
import { spaceProfiles } from "@/modules/spaces/schema";
import type { SessionUser } from "@/modules/users/auth";
import { block } from "@/modules/chat/blocks";
import { BUZZ_COOLDOWN_MS, resetBuzzCooldowns, sendBuzz } from "@/modules/chat/buzz";
import { chatBuzzHandler } from "@/modules/chat/http";
import { subscribe, type HubEvent } from "@/modules/chat/hub";
import { join, setStatus } from "@/modules/chat/presence";
import { makeDb } from "./helpers";

const GENERAL = "00000000-0000-4000-8000-000000000001";
let h: DbHandle;
let n = 0;
const leaves: (() => void)[] = [];
const seen: HubEvent[] = [];
const mk = async (present = true): Promise<SessionUser> => {
  const name = `zum${++n}`;
  const [u] = await h.db.insert(users).values({ email: `${name}@example.com`, name, role: "oyente" }).returning();
  await h.db.insert(spaceProfiles).values({ userId: u.id, username: name, displayName: `Zumbador ${n}`, status: "published" });
  if (present) leaves.push(join(GENERAL, u.id, u.id));
  return { id: u.id, role: u.role, email: u.email, name };
};
beforeAll(async () => {
  h = await makeDb();
  leaves.push(subscribe((e) => seen.push(e)));
});
beforeEach(() => {
  seen.length = 0;
  resetBuzzCooldowns();
});
afterAll(async () => {
  leaves.forEach((l) => l());
  await h.close();
});

describe("zumbido", () => {
  it("avisa solo a la persona, con el nombre de quien lo envía", async () => {
    const [ana, beto] = [await mk(), await mk()];
    await sendBuzz(h.db, GENERAL, ana.id, beto.id);
    expect(seen).toEqual([{ type: "buzz", roomId: GENERAL, toUserId: beto.id, fromName: "Zumbador 1".replace("1", String(n - 1)) }]);
  });

  it("no a uno mismo ni a quien no está en la sala; quien envía debe estar dentro", async () => {
    const [ana, beto, lejos] = [await mk(), await mk(), await mk(false)];
    await expect(sendBuzz(h.db, GENERAL, ana.id, ana.id)).rejects.toMatchObject({ code: "buzz_self" });
    await expect(sendBuzz(h.db, GENERAL, ana.id, lejos.id)).rejects.toMatchObject({ code: "buzz_not_present" });
    await expect(sendBuzz(h.db, GENERAL, lejos.id, beto.id)).rejects.toMatchObject({ code: "buzz_not_present" });
    expect(seen).toHaveLength(0);
  });

  it("un bloqueo en cualquier sentido lo impide, sin revelar quién bloqueó", async () => {
    const [ana, beto, caro] = [await mk(), await mk(), await mk()];
    await block(h.db, beto.id, { username: ana.name });
    await expect(sendBuzz(h.db, GENERAL, ana.id, beto.id)).rejects.toMatchObject({ code: "buzz_blocked" });
    await block(h.db, ana.id, { username: caro.name });
    await expect(sendBuzz(h.db, GENERAL, caro.id, ana.id)).rejects.toMatchObject({ code: "buzz_blocked" });
  });

  it("quien está ocupado no recibe zumbidos", async () => {
    const [ana, beto] = [await mk(), await mk()];
    setStatus(GENERAL, beto.id, { status: "busy" });
    await expect(sendBuzz(h.db, GENERAL, ana.id, beto.id)).rejects.toMatchObject({ code: "buzz_busy" });
    expect(seen).toHaveLength(0);
  });

  it("hay una espera entre zumbidos de la misma persona a la misma persona, pero no a otras", async () => {
    const [ana, beto, caro] = [await mk(), await mk(), await mk()];
    const t = 1_000_000;
    await sendBuzz(h.db, GENERAL, ana.id, beto.id, t);
    await expect(sendBuzz(h.db, GENERAL, ana.id, beto.id, t + 1000)).rejects.toMatchObject({ code: "buzz_cooldown" });
    await expect(sendBuzz(h.db, GENERAL, ana.id, caro.id, t + 1000)).resolves.toBeUndefined();
    await expect(sendBuzz(h.db, GENERAL, ana.id, beto.id, t + BUZZ_COOLDOWN_MS + 1)).resolves.toBeUndefined();
  });

  it("quien envía no puede disparar a mucha gente seguida: máximo 5 destinatarios por minuto", async () => {
    const ana = await mk();
    const t = 5_000_000;
    for (let i = 0; i < 5; i++) await sendBuzz(h.db, GENERAL, ana.id, (await mk()).id, t + i);
    await expect(sendBuzz(h.db, GENERAL, ana.id, (await mk()).id, t + 10)).rejects.toMatchObject({ code: "buzz_cooldown" });
  });
});

describe("por HTTP", () => {
  const origin = { origin: "http://localhost", host: "localhost", "content-type": "application/json" };
  const post = (user: SessionUser | null, body: unknown, ip = "5.5.5.5") => chatBuzzHandler(h.db, user, new Request("http://localhost/api/chat/buzz", { method: "POST", headers: origin, body: JSON.stringify(body) }), ip);

  it("sin cuenta 401; envía por @usuario; errores de dominio 4xx; otro origen 403", async () => {
    const [ana, beto] = [await mk(), await mk()];
    expect((await post(null, { room: "general", username: "x" })).status).toBe(401);
    expect((await post(ana, { room: "general", username: beto.name })).status).toBe(200);
    expect(seen.some((e) => e.type === "buzz")).toBe(true);
    const again = await post(ana, { room: "general", username: beto.name });
    expect(again.status).toBe(429);
    expect((await again.json()).code).toBe("buzz_cooldown");
    expect((await post(ana, { room: "general" })).status).toBe(400);
    const evil = await chatBuzzHandler(h.db, ana, new Request("http://localhost/api/chat/buzz", { method: "POST", headers: { ...origin, origin: "http://evil.example" }, body: JSON.stringify({ room: "general", username: beto.name }) }), "5.5.5.6");
    expect(evil.status).toBe(403);
  });
});
