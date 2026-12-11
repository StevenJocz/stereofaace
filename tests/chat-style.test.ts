import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbHandle } from "@/lib/db";
import { users } from "@/db/schema";
import { createGuest } from "@/modules/chat/guests";
import { chatStyleHandler, publicChatGet, publicChatPost } from "@/modules/chat/http";
import { contrastRatio, normalizeColor, validateStyle } from "@/modules/chat/style";
import { chatIdentity, listMessages, postMessage, saveChatConfig } from "@/modules/chat/service";
import type { SessionUser } from "@/modules/users/auth";
import { makeDb } from "./helpers";

let h: DbHandle;
let ana: SessionUser;
let n = 0;
beforeAll(async () => {
  h = await makeDb();
  const [a] = await h.db.insert(users).values({ email: "adm@example.com", name: "Admin", role: "admin" }).returning();
  await saveChatConfig(h.db, { id: a.id, role: a.role }, { enabled: true, requestsEnabled: true });
  const [u] = await h.db.insert(users).values({ email: "ana@example.com", name: "Ana", role: "oyente" }).returning();
  ana = { id: u.id, role: u.role, email: u.email, name: "Ana" };
});
afterAll(() => h.close());

const req = () => new Request("http://localhost/api/chat/style", { method: "POST", headers: { origin: "http://localhost", host: "localhost" } });
const setStyle = (body: unknown, user: SessionUser | null = ana) => chatStyleHandler(h.db, req(), body, user, `9.9.9.${++n}`);
const lastOf = async () => (await listMessages(h.db, { roomId: "00000000-0000-4000-8000-000000000001" })).messages.at(-1)!;
const say = async (text: string, user: SessionUser = ana) => {
  const id = await chatIdentity(h.db, user);
  return postMessage(h.db, { clientId: id.clientId, nickname: id.nickname, userId: user.id, text });
};

describe("colores válidos", () => {
  it("acepta #rgb y #rrggbb y los deja en minúsculas de 6 dígitos", () => {
    expect(normalizeColor("#FFF")).toBe("#ffffff");
    expect(normalizeColor("#1A2b3C")).toBe("#1a2b3c");
  });
  it("rechaza cualquier otra cosa: nombres, rgb(), url(), CSS inyectado", () => {
    for (const bad of ["red", "rgb(0,0,0)", "#12", "#12345", "#gggggg", "#fff; background:url(x)", "url(javascript:1)", "", null, 5]) expect(normalizeColor(bad)).toBeNull();
  });
  it("mide el contraste y exige que el texto se lea (4,5:1)", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 0);
    expect(validateStyle("#777777", "#808080")).toBeNull();
    expect(validateStyle("#ffffff", "#1f6f43")).toEqual({ text: "#ffffff", bubble: "#1f6f43" });
  });
});

describe("estilo de burbuja", () => {
  it("quien tiene cuenta lo guarda y sus mensajes nuevos lo llevan", async () => {
    expect((await setStyle({ text: "#ffffff", bubble: "#7a1fa2" })).status).toBe(200);
    await say("con color");
    expect(await lastOf()).toMatchObject({ body: "con color", style: { text: "#ffffff", bubble: "#7a1fa2" } });
  });
  it("lo recibe él mismo al abrir la sala", async () => {
    const r = await publicChatGet(h.db, { after: null, user: ana });
    expect((await r.json()).viewer.style).toEqual({ text: "#ffffff", bubble: "#7a1fa2" });
  });
  it("los mensajes ya escritos conservan el estilo con el que se enviaron", async () => {
    await setStyle({ text: "#000000", bubble: "#ffe066" });
    await say("amarillo");
    const all = (await listMessages(h.db, { roomId: "00000000-0000-4000-8000-000000000001" })).messages;
    expect(all.at(-2)!.style).toEqual({ text: "#ffffff", bubble: "#7a1fa2" });
    expect(all.at(-1)!.style).toEqual({ text: "#000000", bubble: "#ffe066" });
  });
  it("rechaza un texto que no se lee y no cambia nada", async () => {
    const r = await setStyle({ text: "#777777", bubble: "#808080" });
    expect(r.status).toBe(400);
    await say("sigue igual");
    expect((await lastOf()).style).toEqual({ text: "#000000", bubble: "#ffe066" });
  });
  it("rechaza CSS inyectado en lugar de un color", async () => {
    expect((await setStyle({ text: "#fff", bubble: "red; background:url(//x)" })).status).toBe(400);
  });
  it("restablecer vuelve al estilo normal", async () => {
    expect((await setStyle({ reset: true })).status).toBe(200);
    await say("normal");
    expect((await lastOf()).style).toBeNull();
  });
  it("un invitado o quien no entró no puede personalizar, y los invitados escriben sin estilo", async () => {
    expect((await setStyle({ text: "#ffffff", bubble: "#000000" }, null)).status).toBe(401);
    const { guest } = await createGuest(h.db, "Visitante Color");
    await publicChatPost(h.db, { room: "general", text: "hola" }, "7.7.7.7", null, guest);
    expect((await lastOf()).style).toBeNull();
  });
});
