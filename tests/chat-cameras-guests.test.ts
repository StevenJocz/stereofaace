import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbHandle } from "@/lib/db";
import { users } from "@/db/schema";
import { answerCameraRequest, cameraState, endCameraAccess, requestCamera, setCameraOn } from "@/modules/chat/cameras";
import { setCamGateway, watchToken } from "@/modules/chat/cam-video";
import { createGuest, guestCookie, type Guest } from "@/modules/chat/guests";
import { chatCamerasHandler } from "@/modules/chat/http";
import { subscribe } from "@/modules/chat/hub";
import { join, peopleIn, setCamera } from "@/modules/chat/presence";
import { chatMutes } from "@/modules/chat/schema";
import { saveChatConfig } from "@/modules/chat/service";
import { spaceProfiles } from "@/modules/spaces/schema";
import { makeDb } from "./helpers";

const GENERAL = "00000000-0000-4000-8000-000000000001";
let h: DbHandle;
let n = 0;
const leaves: (() => void)[] = [];
const minted: { mode: string; identity: string }[] = [];
const kicked: string[] = [];

const owner = async () => {
  const name = `dueno${++n}`;
  const [u] = await h.db.insert(users).values({ email: `${name}@example.com`, name, role: "oyente" }).returning();
  await h.db.insert(spaceProfiles).values({ userId: u.id, username: name, displayName: `Dueña ${n}`, status: "published" });
  leaves.push(join(GENERAL, u.id, u.id));
  setCamera(GENERAL, u.id, true);
  return { id: u.id, name };
};
const guest = async (present = true): Promise<Guest> => {
  const { guest: g } = await createGuest(h.db, `Visita ${++n}`);
  if (present) leaves.push(join(GENERAL, g.clientId, null));
  return g;
};

beforeAll(async () => {
  h = await makeDb();
  const [a] = await h.db.insert(users).values({ email: "adm@example.com", name: "Admin", role: "admin" }).returning();
  await saveChatConfig(h.db, { id: a.id, role: a.role }, { enabled: true, requestsEnabled: true });
  setCamGateway({
    mint: async (o) => (minted.push(o), { url: "wss://lk.example", token: "t" }),
    kick: async (_room, identity) => void kicked.push(identity),
    close: async () => undefined,
  });
});
afterAll(async () => {
  setCamGateway(null);
  leaves.forEach((l) => l());
  await h.close();
});

describe("invitados y cámaras", () => {
  it("un invitado dentro de la sala pide ver; la dueña lo ve marcado como invitado y decide", async () => {
    const [ana, visita] = [await owner(), await guest()];
    const r = await requestCamera(h.db, GENERAL, visita, ana.id);
    expect(r.status).toBe("pending");
    expect((await cameraState(h.db, GENERAL, ana.id)).incoming).toMatchObject([{ id: r.id, nickname: `${visita.nickname} (invitado)`, username: null }]);
    expect((await cameraState(h.db, GENERAL, visita)).outgoing.map((x) => x.id)).toEqual([r.id]);
    await expect(watchToken(h.db, GENERAL, visita, r.id)).rejects.toMatchObject({ code: "not_found" });

    await answerCameraRequest(h.db, GENERAL, ana.id, r.id, true);
    expect((await cameraState(h.db, GENERAL, visita)).watching.map((x) => x.id)).toEqual([r.id]);
    await watchToken(h.db, GENERAL, visita, r.id);
    expect(minted.at(-1)).toMatchObject({ mode: "watch", identity: `v${visita.clientId}` });

    await endCameraAccess(h.db, GENERAL, ana.id, r.id);
    expect(kicked.at(-1)).toBe(`v${visita.clientId}`);
    expect((await cameraState(h.db, GENERAL, visita)).watching).toHaveLength(0);
  });

  it("fuera de la sala no puede pedir, ni dos veces, ni insistir tras un rechazo", async () => {
    const [ana, fuera, visita] = [await owner(), await guest(false), await guest()];
    await expect(requestCamera(h.db, GENERAL, fuera, ana.id)).rejects.toMatchObject({ code: "camera_not_present" });
    const r = await requestCamera(h.db, GENERAL, visita, ana.id);
    await expect(requestCamera(h.db, GENERAL, visita, ana.id)).rejects.toMatchObject({ code: "camera_duplicate" });
    await answerCameraRequest(h.db, GENERAL, ana.id, r.id, false);
    await expect(requestCamera(h.db, GENERAL, visita, ana.id)).rejects.toMatchObject({ code: "camera_cooldown" });
  });

  it("un invitado silenciado no puede pedir ni mirar", async () => {
    const [ana, visita] = [await owner(), await guest()];
    const r = await requestCamera(h.db, GENERAL, visita, ana.id);
    await answerCameraRequest(h.db, GENERAL, ana.id, r.id, true);
    await h.db.insert(chatMutes).values({ clientId: visita.clientId, until: new Date(Date.now() + 60_000) });
    await expect(watchToken(h.db, GENERAL, visita, r.id)).rejects.toMatchObject({ code: "chat_muted" });
    await expect(requestCamera(h.db, GENERAL, visita, (await owner()).id)).rejects.toMatchObject({ code: "chat_muted" });
  });

  it("apagar la cámara corta también el acceso del invitado", async () => {
    const [ana, visita] = [await owner(), await guest()];
    const r = await requestCamera(h.db, GENERAL, visita, ana.id);
    await answerCameraRequest(h.db, GENERAL, ana.id, r.id, true);
    await setCameraOn(h.db, GENERAL, ana.id, false);
    expect((await cameraState(h.db, GENERAL, visita)).watching).toHaveLength(0);
  });

  it("por HTTP puede pedir y cancelar, pero no aceptar ni encender cámara; sin nombre de invitado, nada", async () => {
    const ana = await owner();
    const { token, guest: visita } = await createGuest(h.db, "Visita Http");
    leaves.push(join(GENERAL, visita.clientId, null));
    const call = (body: Record<string, unknown>, who: Guest | null) =>
      chatCamerasHandler(h.db, null, new Request("http://localhost/api/chat/cameras", { method: "POST", headers: { origin: "http://localhost", host: "localhost", cookie: guestCookie(token) }, body: JSON.stringify({ room: "general", ...body }) }), "10.0.0.9", who);
    expect((await call({ action: "request", username: ana.name }, null)).status).toBe(401);
    const asked = await call({ action: "request", username: ana.name }, visita);
    expect(asked.status).toBe(201);
    const { id } = (await asked.json()) as { id: string };
    for (const body of [{ action: "on" }, { action: "accept", id }, { action: "token", mode: "publish" }]) expect((await call(body, visita)).status).toBe(401);
    expect((await call({ action: "end", id }, visita)).status).toBe(200);
  });
});

describe("la propia cámara y la lista de la sala", () => {
  it("al encenderla, mi navegador recibe el aviso para actualizar el botón y abrir mi vista", async () => {
    const ana = await owner();
    setCamera(GENERAL, ana.id, false);
    const seen: string[][] = [];
    const off = subscribe((e) => e.type === "cameras" && seen.push(e.userIds));
    await setCameraOn(h.db, GENERAL, ana.id, true);
    off();
    expect(seen).toContainEqual([ana.id]);
  });

  it("los invitados con nombre salen en la lista y mi propia ficha va marcada", async () => {
    const [ana, visita] = [await owner(), await guest()];
    const people = await peopleIn(h.db, GENERAL, ana.id);
    expect(people).toContainEqual(expect.objectContaining({ nickname: visita.nickname, guest: true, username: null, camera: false, role: null }));
    expect(people.find((p) => p.username === ana.name)).toMatchObject({ self: true });
    expect(people.filter((p) => p.self)).toHaveLength(1);
  });
});
