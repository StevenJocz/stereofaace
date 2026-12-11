import { readdir, rm } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import type { DbHandle } from "@/lib/db";
import { users } from "@/db/schema";
import { KEEP_MESSAGES } from "@/modules/chat/retention";
import { chatMedia, messages } from "@/modules/chat/schema";
import { listMessages, postMessage, saveChatConfig } from "@/modules/chat/service";
import { makeDb } from "./helpers";

// El disco de medios del servidor: aquí, una carpeta temporal propia de esta prueba.
const MEDIA = vi.hoisted(() => {
  const dir = `${process.env.TEMP ?? process.env.TMPDIR ?? "/tmp"}/sf-ret-${process.pid}`;
  process.env.MEDIA_ROOT = dir;
  return dir;
});
const GENERAL = "00000000-0000-4000-8000-000000000001";
const INDIE = "00000000-0000-4000-8000-000000000003";
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
let h: DbHandle;
let root: string;
let who: { clientId: string; nickname: string; userId: string };
let admin: { id: string; role: "admin" };
beforeAll(async () => {
  h = await makeDb();
  root = MEDIA;
  const [a] = await h.db.insert(users).values({ email: "adm@example.com", name: "Admin", role: "admin" }).returning();
  admin = { id: a.id, role: "admin" };
  await saveChatConfig(h.db, admin, { enabled: true, requestsEnabled: true });
  const [u] = await h.db.insert(users).values({ email: "ana@example.com", name: "Ana", role: "oyente" }).returning();
  who = { clientId: `u${u.id.replace(/-/g, "")}`, nickname: "Ana", userId: u.id };
});
afterAll(async () => {
  await h.close();
  await rm(root, { recursive: true, force: true });
});
const count = async (room: string) => (await h.db.select({ id: messages.id }).from(messages).where(eq(messages.conversationId, room))).length;

describe("solo se conservan los últimos 100 mensajes", () => {
  it("el tope es 100", () => expect(KEEP_MESSAGES).toBe(100));

  it("al pasar de 100 se borran de verdad los más antiguos y quedan los 100 últimos", async () => {
    const t0 = Date.now();
    for (let i = 1; i <= 108; i++) await postMessage(h.db, { ...who, roomId: GENERAL, text: `m${i}` }, new Date(t0 + i * 1000));
    expect(await count(GENERAL)).toBe(100);
    const got = (await listMessages(h.db, { roomId: GENERAL, limit: 100 })).messages;
    expect(got).toHaveLength(100);
    expect(got[0].body).toBe("m9");
    expect(got.at(-1)!.body).toBe("m108");
    expect((await listMessages(h.db, { roomId: GENERAL, limit: 100 })).hasMore).toBe(false);
  });

  it("cada sala cuenta aparte", async () => {
    for (let i = 1; i <= 3; i++) await postMessage(h.db, { ...who, roomId: INDIE, text: `i${i}` });
    expect(await count(INDIE)).toBe(3);
    expect(await count(GENERAL)).toBe(100);
  });

  it("no toca los anuncios fijados de la sala", async () => {
    await h.db.insert(messages).values({ conversationId: INDIE, kind: "announcement", clientId: "x", nickname: "Admin", body: "Aviso viejo", createdAt: new Date(2000, 1, 1) });
    for (let i = 1; i <= 101; i++) await postMessage(h.db, { ...who, roomId: INDIE, text: `n${i}` });
    const rows = await h.db.select({ k: messages.kind, b: messages.body }).from(messages).where(eq(messages.conversationId, INDIE));
    expect(rows.filter((r) => r.k === "announcement").map((r) => r.b)).toEqual(["Aviso viejo"]);
    expect(rows.filter((r) => r.k !== "announcement")).toHaveLength(100);
  });

  it("borra también los archivos de los mensajes que se van", async () => {
    await postMessage(h.db, { ...who, roomId: GENERAL, attachment: { kind: "img", bytes: PNG, mime: "image/png", root } });
    expect((await readdir(root)).length).toBe(1);
    expect((await h.db.select().from(chatMedia)).length).toBe(1);
    for (let i = 1; i <= 100; i++) await postMessage(h.db, { ...who, roomId: GENERAL, text: `z${i}` }, new Date(Date.now() + i));
    expect((await readdir(root)).filter((f) => !f.startsWith("."))).toHaveLength(0);
    expect((await h.db.select().from(chatMedia)).length).toBe(0);
  });
});
