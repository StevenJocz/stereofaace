import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { DbHandle } from "@/lib/db";
import { users } from "@/db/schema";
import { spaceProfiles } from "@/modules/spaces/schema";
import type { SessionUser } from "@/modules/users/auth";
import { answerCameraRequest, endCameraAccess, requestCamera, setCameraOn } from "@/modules/chat/cameras";
import { camRoomName, setCamGateway, watchToken, publishToken, type CamGateway } from "@/modules/chat/cam-video";
import { chatCamerasHandler } from "@/modules/chat/http";
import { join, setCamera } from "@/modules/chat/presence";
import { roomMembers } from "@/modules/chat/schema";
import { makeDb } from "./helpers";

const GENERAL = "00000000-0000-4000-8000-000000000001";
let h: DbHandle;
let n = 0;
const leaves: (() => void)[] = [];
const calls: { kind: string; room: string; identity?: string }[] = [];
const fake: CamGateway = {
  async mint(o) {
    calls.push({ kind: "mint:" + o.mode, room: o.room, identity: o.identity });
    return { url: "wss://fake.example", token: `${o.mode}|${o.room}|${o.identity}` };
  },
  async kick(room, identity) {
    calls.push({ kind: "kick", room, identity });
  },
  async close(room) {
    calls.push({ kind: "close", room });
  },
};
const mk = async (on = true): Promise<SessionUser> => {
  const name = `vid${++n}`;
  const [u] = await h.db.insert(users).values({ email: `${name}@example.com`, name, role: "oyente" }).returning();
  await h.db.insert(spaceProfiles).values({ userId: u.id, username: name, displayName: `Vid ${n}`, status: "published" });
  leaves.push(join(GENERAL, u.id, u.id));
  setCamera(GENERAL, u.id, on);
  return { id: u.id, role: u.role, email: u.email, name };
};
beforeAll(async () => {
  h = await makeDb();
});
beforeEach(() => {
  calls.length = 0;
  setCamGateway(fake);
});
afterAll(async () => {
  setCamGateway(null);
  leaves.forEach((l) => l());
  await h.close();
});

describe("publicar la propia cámara", () => {
  it("solo con la cámara encendida y dentro de la sala; la sala de video es propia de esa persona", async () => {
    const [on, off] = [await mk(true), await mk(false)];
    await expect(publishToken(h.db, GENERAL, off)).rejects.toMatchObject({ code: "camera_off" });
    const t = await publishToken(h.db, GENERAL, on);
    expect(t.room).toBe(camRoomName(GENERAL, on.id));
    expect(calls[0].kind).toBe("mint:publish");
    expect(camRoomName(GENERAL, on.id)).not.toBe(camRoomName(GENERAL, off.id));
  });
});

describe("ver la cámara de otra persona", () => {
  it("sin solicitud aceptada no hay token; pendiente y rechazada tampoco", async () => {
    const [ana, beto] = [await mk(), await mk()];
    const r = await requestCamera(h.db, GENERAL, ana.id, beto.id);
    await expect(watchToken(h.db, GENERAL, ana, r.id)).rejects.toMatchObject({ code: "not_found" });
    await answerCameraRequest(h.db, GENERAL, beto.id, r.id, false);
    await expect(watchToken(h.db, GENERAL, ana, r.id)).rejects.toMatchObject({ code: "not_found" });
    expect(calls.some((c) => c.kind.startsWith("mint"))).toBe(false);
  });

  it("aceptada: token solo para la sala de video de esa persona, con la identidad de quien mira", async () => {
    const [ana, beto, caro] = [await mk(), await mk(), await mk()];
    const r = await requestCamera(h.db, GENERAL, ana.id, beto.id);
    await answerCameraRequest(h.db, GENERAL, beto.id, r.id, true);
    const t = await watchToken(h.db, GENERAL, ana, r.id);
    expect(t.room).toBe(camRoomName(GENERAL, beto.id));
    expect(calls.at(-1)).toMatchObject({ kind: "mint:watch", room: camRoomName(GENERAL, beto.id) });
    // otra persona no puede usar la solicitud ajena
    await expect(watchToken(h.db, GENERAL, caro, r.id)).rejects.toMatchObject({ code: "not_found" });
  });

  it("si quien comparte apagó la cámara, no hay token", async () => {
    const [ana, beto] = [await mk(), await mk()];
    const r = await requestCamera(h.db, GENERAL, ana.id, beto.id);
    await answerCameraRequest(h.db, GENERAL, beto.id, r.id, true);
    setCamera(GENERAL, beto.id, false);
    await expect(watchToken(h.db, GENERAL, ana, r.id)).rejects.toMatchObject({ code: "camera_off" });
  });

  it("la moderación tiene token sin que nadie acepte", async () => {
    const [mod, beto] = [await mk(), await mk()];
    await h.db.insert(roomMembers).values({ conversationId: GENERAL, userId: mod.id, role: "moderator" });
    const r = await requestCamera(h.db, GENERAL, mod.id, beto.id);
    expect(r.status).toBe("monitor");
    await expect(watchToken(h.db, GENERAL, mod, r.id)).resolves.toMatchObject({ room: camRoomName(GENERAL, beto.id) });
  });
});

describe("cortar de verdad", () => {
  it("dejar de ver o quitar el permiso expulsa a quien mira de la sala de video", async () => {
    const [ana, beto] = [await mk(), await mk()];
    const r = await requestCamera(h.db, GENERAL, ana.id, beto.id);
    await answerCameraRequest(h.db, GENERAL, beto.id, r.id, true);
    calls.length = 0;
    await endCameraAccess(h.db, GENERAL, beto.id, r.id);
    expect(calls).toContainEqual({ kind: "kick", room: camRoomName(GENERAL, beto.id), identity: expect.stringContaining(ana.id.replace(/-/g, "")) });
  });

  it("apagar la cámara cierra su sala de video", async () => {
    const beto = await mk();
    calls.length = 0;
    await setCameraOn(h.db, GENERAL, beto.id, false);
    expect(calls).toContainEqual({ kind: "close", room: camRoomName(GENERAL, beto.id) });
  });

  it("si LiveKit falla al cortar, el permiso se quita igual", async () => {
    setCamGateway({ ...fake, kick: async () => Promise.reject(new Error("caído")) });
    const [ana, beto] = [await mk(), await mk()];
    const r = await requestCamera(h.db, GENERAL, ana.id, beto.id);
    await answerCameraRequest(h.db, GENERAL, beto.id, r.id, true);
    await expect(endCameraAccess(h.db, GENERAL, ana.id, r.id)).resolves.toBeUndefined();
  });
});

describe("por HTTP", () => {
  const origin = { origin: "http://localhost", host: "localhost", "content-type": "application/json" };
  const post = (user: SessionUser | null, body: unknown) => chatCamerasHandler(h.db, user, new Request("http://localhost/api/chat/cameras", { method: "POST", headers: origin, body: JSON.stringify(body) }), "4.4.4.4");

  it("entrega el token de publicar y de ver; sin permiso responde 404; sin cuenta 401", async () => {
    const [ana, beto] = [await mk(), await mk()];
    expect((await post(null, { action: "token", room: "general", mode: "publish" })).status).toBe(401);
    const pub = await post(beto, { action: "token", room: "general", mode: "publish" });
    expect(pub.status).toBe(200);
    expect(await pub.json()).toMatchObject({ url: "wss://fake.example", token: expect.stringContaining("publish|") });
    const r = await requestCamera(h.db, GENERAL, ana.id, beto.id);
    expect((await post(ana, { action: "token", room: "general", mode: "watch", id: r.id })).status).toBe(404);
    await answerCameraRequest(h.db, GENERAL, beto.id, r.id, true);
    expect((await post(ana, { action: "token", room: "general", mode: "watch", id: r.id })).status).toBe(200);
    expect((await post(ana, { action: "token", room: "general", mode: "otro" })).status).toBe(400);
  });

  it("sin LiveKit configurado avisa 503 en vez de fingir", async () => {
    setCamGateway(null);
    const prev = { u: process.env.LIVEKIT_URL, k: process.env.LIVEKIT_API_KEY, s: process.env.LIVEKIT_API_SECRET };
    delete process.env.LIVEKIT_URL;
    delete process.env.LIVEKIT_API_KEY;
    delete process.env.LIVEKIT_API_SECRET;
    const beto = await mk();
    const res = await post(beto, { action: "token", room: "general", mode: "publish" });
    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe("video_unavailable");
    Object.assign(process.env, { LIVEKIT_URL: prev.u, LIVEKIT_API_KEY: prev.k, LIVEKIT_API_SECRET: prev.s });
    for (const k of ["LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET"]) if (process.env[k] === undefined) delete process.env[k];
  });
});


