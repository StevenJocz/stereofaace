import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, migrateDb, type DbHandle } from "@/lib/db";
import type { Actor } from "@/lib/rbac";
import { conversations, messages, users } from "@/db/schema";
import { assertRoomAccess, GENERAL_ID } from "@/modules/chat/conversations";
import { deleteMessage, listMessages, listMessagesAdmin, postMessage, saveChatConfig } from "@/modules/chat/service";
import { makeDb } from "./helpers";

let h: DbHandle;
let locutor: Actor;
beforeAll(async () => {
  h = await makeDb();
  const [u] = await h.db.insert(users).values({ email: "loc@example.com", name: "loc", role: "locutor" }).returning();
  locutor = { id: u.id, role: u.role };
});
afterAll(() => h.close());

describe("acceso a conversaciones", () => {
  it("la sala General existe y es pública", async () => {
    await expect(assertRoomAccess(h.db, GENERAL_ID)).resolves.toBeUndefined();
  });

  it("un privado no se puede abrir, ni aparece en el chat ni en el estudio, ni el equipo lo toca", async () => {
    const [dm] = await h.db.insert(conversations).values({ kind: "direct", title: "privado" }).returning();
    await expect(assertRoomAccess(h.db, dm.id)).rejects.toMatchObject({ code: "not_found" });
    const [row] = await h.db.insert(messages).values({ conversationId: dm.id, clientId: "c9", nickname: "Ana", body: "secreto" }).returning();
    expect(JSON.stringify(await listMessages(h.db, {}))).not.toContain("secreto");
    expect(JSON.stringify(await listMessagesAdmin(h.db, locutor, {}))).not.toContain("secreto");
    await deleteMessage(h.db, locutor, row.seq);
    const [after] = await h.db.select().from(messages).where(eq(messages.seq, row.seq));
    expect(after.deletedAt).toBeNull();
  });
});

describe("copia de los mensajes anteriores (migración 0020)", () => {
  it("los lleva a General con el mismo orden y su autor, y los nuevos siguen después", async () => {
    // Base migrada solo hasta la 0019.
    const old = fs.mkdtempSync(path.join(os.tmpdir(), "sf-mig-"));
    fs.cpSync("drizzle", old, { recursive: true });
    const journalPath = path.join(old, "meta", "_journal.json");
    const journal = JSON.parse(fs.readFileSync(journalPath, "utf8"));
    journal.entries = journal.entries.filter((e: { idx: number }) => e.idx <= 19);
    fs.writeFileSync(journalPath, JSON.stringify(journal));
    const db = await createDb({ pgliteDir: null, url: "" });
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    await migrate(db.db as never, { migrationsFolder: old });

    const [ana] = await db.db.insert(users).values({ email: "ana@example.com", name: "Ana", role: "oyente" }).returning();
    const client = "u" + ana.id.replace(/-/g, "");
    await db.db.execute(sql`insert into chat_messages (seq, client_id, nickname, body) values (41, ${client}, 'Ana', 'primero'), (42, 'c1', 'Beto', 'segundo')`);
    await db.db.execute(sql`select setval(pg_get_serial_sequence('chat_messages', 'seq'), 42)`);

    await migrateDb(db);
    const rows = await db.db.select().from(messages).orderBy(messages.seq);
    expect(rows.map((r) => [r.seq, r.body, r.conversationId, r.authorId])).toEqual([
      [41, "primero", GENERAL_ID, ana.id],
      [42, "segundo", GENERAL_ID, null],
    ]);

    const [u] = await db.db.insert(users).values({ email: "l2@example.com", name: "l2", role: "locutor" }).returning();
    await saveChatConfig(db.db, { id: u.id, role: u.role }, { enabled: true, requestsEnabled: false });
    const next = await postMessage(db.db, { clientId: "c2", nickname: "Caro", text: "tercero" });
    expect(next.id).toBeGreaterThan(42);
    await db.close();
    fs.rmSync(old, { recursive: true, force: true });
  });
});
