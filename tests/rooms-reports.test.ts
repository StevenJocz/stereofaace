import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbHandle } from "@/lib/db";
import { resetRateLimits } from "@/lib/rate-limit";
import { ForbiddenError, type Actor } from "@/lib/rbac";
import { auditLogs, users } from "@/db/schema";
import type { SessionUser } from "@/modules/users/auth";
import { setRoomRole } from "@/modules/chat/moderation";
import { closeMessageReport, listMessageReports, reportMessage } from "@/modules/chat/reports";
import { createRoom, setRoomArchived } from "@/modules/chat/rooms";
import { reportsHandler } from "@/modules/chat/rooms-http";
import { postMessage, saveChatConfig } from "@/modules/chat/service";
import { makeDb } from "./helpers";

const ELECTRO = "00000000-0000-4000-8000-000000000002";
const INDIE = "00000000-0000-4000-8000-000000000003";
let h: DbHandle;
let n = 0;
const mk = async (role: Actor["role"] = "oyente"): Promise<SessionUser> => {
  const name = `rp${++n}`;
  const [u] = await h.db.insert(users).values({ email: `${name}@example.com`, name, role }).returning();
  return { id: u.id, role: u.role, email: u.email, name };
};
let admin: SessionUser, mod: SessionUser, ana: SessionUser, malo: SessionUser;
beforeAll(async () => {
  h = await makeDb();
  [admin, mod, ana, malo] = [await mk("admin"), await mk(), await mk(), await mk()];
  await saveChatConfig(h.db, admin, { enabled: true, requestsEnabled: true });
  await setRoomRole(h.db, admin, INDIE, mod.id, "moderator");
});
afterAll(() => h.close());

const say = (roomId: string, text: string) => postMessage(h.db, { clientId: "x" + ++n, userId: malo.id, nickname: "Malo", text, roomId }, new Date(Date.now() + n));

describe("reportes de mensajes", () => {
  it("uno por persona y mensaje; cada equipo ve y cierra solo los de su sala", async () => {
    const a = await say(INDIE, "spam indie");
    const b = await say(ELECTRO, "spam electro");
    await reportMessage(h.db, ana.id, { messageId: a.id, reason: "spam" });
    await reportMessage(h.db, ana.id, { messageId: a.id, reason: "ofensivo" });
    await reportMessage(h.db, ana.id, { messageId: b.id, reason: "otro", detail: "mira esto" });
    const mine = await listMessageReports(h.db, mod);
    expect(mine.map((r) => [r.room, r.body, r.reason])).toEqual([["Indie", "spam indie", "spam"]]);
    expect(JSON.stringify(mine)).not.toContain(ana.id);
    await expect(listMessageReports(h.db, ana)).rejects.toBeInstanceOf(ForbiddenError);
    const all = await listMessageReports(h.db, admin);
    expect(all).toHaveLength(2);
    await expect(closeMessageReport(h.db, mod, all.find((r) => r.room === "Electrónica")!.id)).rejects.toBeInstanceOf(ForbiddenError);
    await closeMessageReport(h.db, mod, mine[0].id);
    expect(await listMessageReports(h.db, mod)).toEqual([]);
    expect((await h.db.select().from(auditLogs)).map((x) => x.action)).toContain("chat.report_close");
  });

  it("no se reporta lo que no se puede leer, ni con motivo inventado", async () => {
    const room = await createRoom(h.db, admin, { title: "Cerrada", slug: "cerrada", frequency: "92.0" });
    const m = await say(room.id, "dentro");
    await setRoomArchived(h.db, admin, room.id, true);
    await expect(reportMessage(h.db, ana.id, { messageId: m.id, reason: "spam" })).rejects.toMatchObject({ code: "not_found" });
    await expect(reportMessage(h.db, ana.id, { messageId: 999999, reason: "spam" })).rejects.toMatchObject({ code: "not_found" });
    await expect(reportMessage(h.db, ana.id, { messageId: m.id, reason: "porque sí" })).rejects.toThrow();
  });

  it("la ruta exige cuenta y origen propio, y limita el ritmo", async () => {
    resetRateLimits();
    const m = await say(INDIE, "otro");
    const req = (body: unknown, origin = "http://localhost:3000") =>
      new Request("http://localhost:3000/api/rooms/reports", { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body) });
    const body = { messageId: m.id, reason: "spam" };
    expect((await reportsHandler(h.db, null, req(body))).status).toBe(401);
    expect((await reportsHandler(h.db, ana, req(body, "http://malo.example"))).status).toBe(403);
    for (let i = 0; i < 10; i++) expect((await reportsHandler(h.db, ana, req(body))).status).toBe(200);
    expect((await reportsHandler(h.db, ana, req(body))).status).toBe(429);
    expect((await reportsHandler(h.db, ana, new Request("http://localhost:3000/api/rooms/reports"))).status).toBe(403);
    expect((await reportsHandler(h.db, mod, new Request("http://localhost:3000/api/rooms/reports"))).status).toBe(200);
  });
});
