import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbHandle } from "@/lib/db";
import { users } from "@/db/schema";
import { spaceProfiles } from "@/modules/spaces/schema";
import type { SessionUser } from "@/modules/users/auth";
import { chatStatusHandler } from "@/modules/chat/http";
import { effectiveStatus, join, peopleIn, setStatus } from "@/modules/chat/presence";
import { makeDb } from "./helpers";

const GENERAL = "00000000-0000-4000-8000-000000000001";
let h: DbHandle;
let n = 0;
const leaves: (() => void)[] = [];
const mk = async (present = true): Promise<SessionUser> => {
  const name = `est${++n}`;
  const [u] = await h.db.insert(users).values({ email: `${name}@example.com`, name, role: "oyente" }).returning();
  await h.db.insert(spaceProfiles).values({ userId: u.id, username: name, displayName: `Estado ${n}`, status: "published" });
  if (present) leaves.push(join(GENERAL, u.id, u.id));
  return { id: u.id, role: u.role, email: u.email, name };
};
const statusOf = async (viewer: SessionUser, of: SessionUser) => (await peopleIn(h.db, GENERAL, viewer.id)).find((p) => p.username === of.name)?.status;
beforeAll(async () => {
  h = await makeDb();
});
afterAll(async () => {
  leaves.forEach((l) => l());
  await h.close();
});

describe("estado de presencia", () => {
  it("por defecto está en línea", async () => {
    const [a, b] = [await mk(), await mk()];
    expect(await statusOf(a, b)).toBe("online");
  });

  it("ocupado y ausente se eligen a mano", async () => {
    const [a, b] = [await mk(), await mk()];
    expect(setStatus(GENERAL, b.id, { status: "busy" })).toBe(true);
    expect(await statusOf(a, b)).toBe("busy");
    setStatus(GENERAL, b.id, { status: "away" });
    expect(await statusOf(a, b)).toBe("away");
    setStatus(GENERAL, b.id, { status: "online" });
    expect(await statusOf(a, b)).toBe("online");
  });

  it("la inactividad pone ausente a quien está en línea, y volver lo devuelve", async () => {
    const [a, b] = [await mk(), await mk()];
    setStatus(GENERAL, b.id, { idle: true });
    expect(await statusOf(a, b)).toBe("away");
    setStatus(GENERAL, b.id, { idle: false });
    expect(await statusOf(a, b)).toBe("online");
  });

  it("la inactividad no cambia lo que se eligió a mano: ocupado sigue ocupado", () => {
    expect(effectiveStatus({ status: "busy", idle: true })).toBe("busy");
    expect(effectiveStatus({ status: "away", idle: false })).toBe("away");
    expect(effectiveStatus({ status: "online", idle: true })).toBe("away");
  });

  it("no se puede cambiar fuera de la sala, y al salir y volver empieza en línea", async () => {
    const fuera = await mk(false);
    expect(setStatus(GENERAL, fuera.id, { status: "busy" })).toBe(false);
    const b = await mk();
    setStatus(GENERAL, b.id, { status: "busy" });
    leaves.pop()?.();
    leaves.push(join(GENERAL, b.id, b.id));
    expect(await statusOf(fuera, b)).toBe("online");
  });
});

describe("por HTTP", () => {
  const origin = { origin: "http://localhost", host: "localhost", "content-type": "application/json" };
  const post = (user: SessionUser | null, body: unknown, ip = "3.3.3.3") => chatStatusHandler(h.db, user, new Request("http://localhost/api/chat/status", { method: "POST", headers: origin, body: JSON.stringify(body) }), ip);

  it("sin cuenta: 401", async () => {
    expect((await post(null, { room: "general", status: "busy" })).status).toBe(401);
  });
  it("cambia el estado y la inactividad; rechaza valores raros y otro origen", async () => {
    const [a, b] = [await mk(), await mk()];
    expect((await post(b, { room: "general", status: "busy" })).status).toBe(200);
    expect(await statusOf(a, b)).toBe("busy");
    expect((await post(b, { room: "general", status: "online", idle: true })).status).toBe(200);
    expect(await statusOf(a, b)).toBe("away");
    expect((await post(b, { room: "general", status: "dormido" })).status).toBe(400);
    expect((await post(b, { room: "general" })).status).toBe(400);
    const evil = await chatStatusHandler(h.db, b, new Request("http://localhost/api/chat/status", { method: "POST", headers: { ...origin, origin: "http://evil.example" }, body: JSON.stringify({ room: "general", status: "busy" }) }), "3.3.3.4");
    expect(evil.status).toBe(403);
  });
  it("fuera de la sala responde 403", async () => {
    const fuera = await mk(false);
    expect((await post(fuera, { room: "general", status: "busy" })).status).toBe(403);
  });
});
