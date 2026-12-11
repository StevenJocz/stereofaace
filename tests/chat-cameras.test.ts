import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbHandle } from "@/lib/db";
import { users } from "@/db/schema";
import { roomMembers } from "@/modules/chat/schema";
import { spaceProfiles } from "@/modules/spaces/schema";
import type { SessionUser } from "@/modules/users/auth";
import { block } from "@/modules/chat/blocks";
import { MAX_WATCHING, answerCameraRequest, cameraState, endCameraAccess, requestCamera, setCameraOn } from "@/modules/chat/cameras";
import { chatCamerasHandler } from "@/modules/chat/http";
import { join, peopleIn, setCamera } from "@/modules/chat/presence";
import { saveChatConfig } from "@/modules/chat/service";
import { makeDb } from "./helpers";

const GENERAL = "00000000-0000-4000-8000-000000000001";
let h: DbHandle;
let n = 0;
const leaves: (() => void)[] = [];
/** Una cuenta que está dentro de la sala ahora mismo. */
const mk = async (present = true): Promise<SessionUser> => {
  const name = `cam${++n}`;
  const [u] = await h.db.insert(users).values({ email: `${name}@example.com`, name, role: "oyente" }).returning();
  await h.db.insert(spaceProfiles).values({ userId: u.id, username: name, displayName: `Persona ${n}`, status: "published" });
  if (present) {
    leaves.push(join(GENERAL, u.id, u.id));
    setCamera(GENERAL, u.id, true);
  }
  return { id: u.id, role: u.role, email: u.email, name };
};
beforeAll(async () => {
  h = await makeDb();
  const [a] = await h.db.insert(users).values({ email: "adm@example.com", name: "Admin", role: "admin" }).returning();
  await saveChatConfig(h.db, { id: a.id, role: a.role }, { enabled: true, requestsEnabled: true });
});
afterAll(async () => {
  leaves.forEach((l) => l());
  await h.close();
});

describe("solicitar ver una cámara", () => {
  it("queda pendiente y la persona la ve como entrante; el que pide la ve como enviada", async () => {
    const [ana, beto] = [await mk(), await mk()];
    const r = await requestCamera(h.db, GENERAL, ana.id, beto.id);
    expect(r.status).toBe("pending");
    const st = await cameraState(h.db, GENERAL, beto.id);
    expect(st.incoming).toMatchObject([{ id: r.id, nickname: expect.stringContaining("Persona") }]);
    expect((await cameraState(h.db, GENERAL, ana.id)).outgoing.map((x) => x.id)).toEqual([r.id]);
    expect((await cameraState(h.db, GENERAL, ana.id)).incoming).toHaveLength(0);
  });

  it("no a uno mismo, no dos pendientes iguales, no a quien no está en la sala", async () => {
    const [ana, beto, lejos] = [await mk(), await mk(), await mk(false)];
    await expect(requestCamera(h.db, GENERAL, ana.id, ana.id)).rejects.toMatchObject({ code: "camera_self" });
    await requestCamera(h.db, GENERAL, ana.id, beto.id);
    await expect(requestCamera(h.db, GENERAL, ana.id, beto.id)).rejects.toMatchObject({ code: "camera_duplicate" });
    await expect(requestCamera(h.db, GENERAL, ana.id, lejos.id)).rejects.toMatchObject({ code: "camera_not_present" });
  });

  it("quien no está en la sala no puede pedir", async () => {
    const [fuera, beto] = [await mk(false), await mk()];
    await expect(requestCamera(h.db, GENERAL, fuera.id, beto.id)).rejects.toMatchObject({ code: "camera_not_present" });
  });

  it("un bloqueo en cualquier sentido lo impide, sin decir quién bloqueó", async () => {
    const [ana, beto, caro] = [await mk(), await mk(), await mk()];
    await block(h.db, beto.id, { username: ana.name });
    await expect(requestCamera(h.db, GENERAL, ana.id, beto.id)).rejects.toMatchObject({ code: "camera_blocked" });
    await block(h.db, ana.id, { username: caro.name });
    await expect(requestCamera(h.db, GENERAL, caro.id, ana.id)).rejects.toMatchObject({ code: "camera_blocked" });
  });
});

describe("cámara encendida", () => {
  it("solo se puede pedir a quien la tiene encendida, y se le ve el icono en la lista", async () => {
    const [ana, beto] = [await mk(), await mk()];
    setCamera(GENERAL, beto.id, false);
    await expect(requestCamera(h.db, GENERAL, ana.id, beto.id)).rejects.toMatchObject({ code: "camera_off" });
    expect((await peopleIn(h.db, GENERAL, ana.id)).find((p) => p.username === beto.name)?.camera).toBe(false);
    await setCameraOn(h.db, GENERAL, beto.id, true);
    expect((await peopleIn(h.db, GENERAL, ana.id)).find((p) => p.username === beto.name)?.camera).toBe(true);
    await expect(requestCamera(h.db, GENERAL, ana.id, beto.id)).resolves.toBeTruthy();
  });

  it("apagarla corta las solicitudes y los accesos de esa persona", async () => {
    const [ana, beto, caro] = [await mk(), await mk(), await mk()];
    const r = await requestCamera(h.db, GENERAL, ana.id, beto.id);
    await answerCameraRequest(h.db, GENERAL, beto.id, r.id, true);
    await requestCamera(h.db, GENERAL, caro.id, beto.id);
    await setCameraOn(h.db, GENERAL, beto.id, false);
    expect((await cameraState(h.db, GENERAL, ana.id)).watching).toHaveLength(0);
    expect((await cameraState(h.db, GENERAL, beto.id)).incoming).toHaveLength(0);
  });

  it("no se puede encender sin estar dentro de la sala", async () => {
    const fuera = await mk(false);
    await expect(setCameraOn(h.db, GENERAL, fuera.id, true)).rejects.toMatchObject({ code: "camera_not_present" });
  });
});

describe("administración y moderación", () => {
  const staff = async (kind: "admin" | "moderator"): Promise<SessionUser> => {
    const u = await mk();
    if (kind === "admin") await h.db.update(users).set({ role: "admin" }).where(eq(users.id, u.id));
    else await h.db.insert(roomMembers).values({ conversationId: GENERAL, userId: u.id, role: "moderator" });
    return { ...u, role: kind === "admin" ? "admin" : u.role };
  };

  it("ven la cámara sin pedir permiso; la persona no recibe solicitud pero sí un aviso de quién la ve", async () => {
    for (const kind of ["admin", "moderator"] as const) {
      const [mod, beto] = [await staff(kind), await mk()];
      const r = await requestCamera(h.db, GENERAL, mod.id, beto.id);
      expect(r.status).toBe("monitor");
      expect((await cameraState(h.db, GENERAL, mod.id)).watching.map((x) => x.id)).toEqual([r.id]);
      const b = await cameraState(h.db, GENERAL, beto.id);
      expect(b.incoming).toHaveLength(0);
      expect(b.monitors.map((x) => x.id)).toEqual([r.id]);
    }
  });

  it("sigue necesitando que la cámara esté encendida y respeta el tope de 8", async () => {
    const [mod, apagada] = [await staff("moderator"), await mk()];
    setCamera(GENERAL, apagada.id, false);
    await expect(requestCamera(h.db, GENERAL, mod.id, apagada.id)).rejects.toMatchObject({ code: "camera_off" });
    for (let i = 0; i < 8; i++) await requestCamera(h.db, GENERAL, mod.id, (await mk()).id);
    await expect(requestCamera(h.db, GENERAL, mod.id, (await mk()).id)).rejects.toMatchObject({ code: "camera_limit" });
  });

  it("un bloqueo previo no les cierra el paso; quien comparte no puede cortarlo, solo apagar su cámara", async () => {
    const [mod, beto] = [await staff("moderator"), await mk()];
    await block(h.db, beto.id, { username: mod.name });
    const r = await requestCamera(h.db, GENERAL, mod.id, beto.id);
    await expect(endCameraAccess(h.db, GENERAL, beto.id, r.id)).rejects.toMatchObject({ code: "not_found" });
    expect((await cameraState(h.db, GENERAL, mod.id)).watching).toHaveLength(1);
    await setCameraOn(h.db, GENERAL, beto.id, false);
    expect((await cameraState(h.db, GENERAL, mod.id)).watching).toHaveLength(0);
  });

  it("la moderación sí puede dejar de ver", async () => {
    const [mod, beto] = [await staff("admin"), await mk()];
    const r = await requestCamera(h.db, GENERAL, mod.id, beto.id);
    await endCameraAccess(h.db, GENERAL, mod.id, r.id);
    expect((await cameraState(h.db, GENERAL, beto.id)).monitors).toHaveLength(0);
  });

  it("alguien con rol de altavoz no tiene ese permiso", async () => {
    const [voz, beto] = [await mk(), await mk()];
    await h.db.insert(roomMembers).values({ conversationId: GENERAL, userId: voz.id, role: "speaker" });
    expect((await requestCamera(h.db, GENERAL, voz.id, beto.id)).status).toBe("pending");
  });
});

describe("responder", () => {
  it("solo quien recibe la solicitud acepta; entonces ambos lo ven como activo", async () => {
    const [ana, beto, caro] = [await mk(), await mk(), await mk()];
    const r = await requestCamera(h.db, GENERAL, ana.id, beto.id);
    await expect(answerCameraRequest(h.db, GENERAL, caro.id, r.id, true)).rejects.toMatchObject({ code: "not_found" });
    await expect(answerCameraRequest(h.db, GENERAL, ana.id, r.id, true)).rejects.toMatchObject({ code: "not_found" });
    await answerCameraRequest(h.db, GENERAL, beto.id, r.id, true);
    expect((await cameraState(h.db, GENERAL, ana.id)).watching.map((x) => x.id)).toEqual([r.id]);
    expect((await cameraState(h.db, GENERAL, beto.id)).sharing.map((x) => x.id)).toEqual([r.id]);
    expect((await cameraState(h.db, GENERAL, beto.id)).incoming).toHaveLength(0);
    await expect(answerCameraRequest(h.db, GENERAL, beto.id, r.id, false)).rejects.toMatchObject({ code: "not_found" });
  });

  it("al rechazar, no se puede volver a pedir a esa persona durante un rato", async () => {
    const [ana, beto] = [await mk(), await mk()];
    const r = await requestCamera(h.db, GENERAL, ana.id, beto.id);
    await answerCameraRequest(h.db, GENERAL, beto.id, r.id, false);
    expect((await cameraState(h.db, GENERAL, ana.id)).outgoing).toHaveLength(0);
    await expect(requestCamera(h.db, GENERAL, ana.id, beto.id)).rejects.toMatchObject({ code: "camera_cooldown" });
    await expect(requestCamera(h.db, GENERAL, ana.id, beto.id, new Date(Date.now() + 11 * 60_000))).resolves.toMatchObject({ status: "pending" });
  });

  it("cualquiera de los dos puede terminar el acceso; quien pide también cancela lo pendiente", async () => {
    const [ana, beto, caro] = [await mk(), await mk(), await mk()];
    const r = await requestCamera(h.db, GENERAL, ana.id, beto.id);
    await answerCameraRequest(h.db, GENERAL, beto.id, r.id, true);
    await expect(endCameraAccess(h.db, GENERAL, caro.id, r.id)).rejects.toMatchObject({ code: "not_found" });
    await endCameraAccess(h.db, GENERAL, beto.id, r.id);
    expect((await cameraState(h.db, GENERAL, ana.id)).watching).toHaveLength(0);
    const p = await requestCamera(h.db, GENERAL, ana.id, caro.id);
    await endCameraAccess(h.db, GENERAL, ana.id, p.id);
    expect((await cameraState(h.db, GENERAL, caro.id)).incoming).toHaveLength(0);
  });

  it("si quien comparte sale de la sala, deja de contar como activo", async () => {
    const [ana, beto] = [await mk(), await mk(false)];
    const leave = join(GENERAL, beto.id, beto.id);
    setCamera(GENERAL, beto.id, true);
    const r = await requestCamera(h.db, GENERAL, ana.id, beto.id);
    await answerCameraRequest(h.db, GENERAL, beto.id, r.id, true);
    expect((await cameraState(h.db, GENERAL, ana.id)).watching).toHaveLength(1);
    leave();
    expect((await cameraState(h.db, GENERAL, ana.id)).watching).toHaveLength(0);
  });
});

describe("hasta 8 cámaras a la vez", () => {
  it("el tope es 8 y vale para quien mira, no para quien comparte", async () => {
    expect(MAX_WATCHING).toBe(8);
    const viewer = await mk();
    const owners: SessionUser[] = [];
    for (let i = 0; i < 8; i++) {
      const o = await mk();
      owners.push(o);
      const r = await requestCamera(h.db, GENERAL, viewer.id, o.id);
      await answerCameraRequest(h.db, GENERAL, o.id, r.id, true);
    }
    expect((await cameraState(h.db, GENERAL, viewer.id)).watching).toHaveLength(8);
    const noveno = await mk();
    await expect(requestCamera(h.db, GENERAL, viewer.id, noveno.id)).rejects.toMatchObject({ code: "camera_limit" });
    // otra persona sí puede pedir la cámara de alguien que ya otro ve
    const otra = await mk();
    await expect(requestCamera(h.db, GENERAL, otra.id, owners[0].id)).resolves.toBeTruthy();
    // dejar de ver una libera un lugar
    const first = (await cameraState(h.db, GENERAL, viewer.id)).watching[0];
    await endCameraAccess(h.db, GENERAL, viewer.id, first.id);
    await expect(requestCamera(h.db, GENERAL, viewer.id, noveno.id)).resolves.toBeTruthy();
  });

  it("las solicitudes pendientes tampoco pueden pasar de 8 mientras ya ves cámaras: se cuentan juntas", async () => {
    const viewer = await mk();
    for (let i = 0; i < 8; i++) await requestCamera(h.db, GENERAL, viewer.id, (await mk()).id);
    await expect(requestCamera(h.db, GENERAL, viewer.id, (await mk()).id)).rejects.toMatchObject({ code: "camera_limit" });
  });
});

describe("por HTTP", () => {
  const origin = { origin: "http://localhost", host: "localhost", "content-type": "application/json" };
  const post = (user: SessionUser | null, body: unknown, ip = "2.2.2.2") => chatCamerasHandler(h.db, user, new Request("http://localhost/api/chat/cameras", { method: "POST", headers: origin, body: JSON.stringify(body) }), ip);
  const get = (user: SessionUser | null) => chatCamerasHandler(h.db, user, new Request("http://localhost/api/chat/cameras?room=general"), "2.2.2.2");

  it("sin cuenta: 401", async () => {
    expect((await get(null)).status).toBe(401);
    expect((await post(null, { action: "request", room: "general", username: "x" })).status).toBe(401);
  });
  it("pedir por @usuario, ver lo entrante y aceptarlo", async () => {
    const [ana, beto] = [await mk(), await mk()];
    expect((await post(ana, { action: "request", room: "general", username: beto.name })).status).toBe(201);
    const incoming = ((await (await get(beto)).json()) as { incoming: { id: string }[] }).incoming;
    expect(incoming).toHaveLength(1);
    expect((await post(beto, { action: "accept", room: "general", id: incoming[0].id })).status).toBe(200);
    expect(((await (await get(ana)).json()) as { watching: unknown[] }).watching).toHaveLength(1);
  });
  it("errores de dominio salen como 4xx con mensaje, y exige mismo origen", async () => {
    const ana = await mk();
    const self = await post(ana, { action: "request", room: "general", username: ana.name });
    expect(self.status).toBe(400);
    expect((await self.json()).code).toBe("camera_self");
    const evil = await chatCamerasHandler(h.db, ana, new Request("http://localhost/api/chat/cameras", { method: "POST", headers: { ...origin, origin: "http://evil.example" }, body: JSON.stringify({ action: "request", room: "general", username: "x" }) }), "2.2.2.3");
    expect(evil.status).toBe(403);
    expect((await post(ana, { action: "dance" })).status).toBe(400);
  });
});
