import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbHandle } from "@/lib/db";
import { users } from "@/db/schema";
import { spaceProfiles } from "@/modules/spaces/schema";
import type { SessionUser } from "@/modules/users/auth";
import { createGuest, guestByToken, GUEST_IDLE_MS } from "@/modules/chat/guests";
import { publicChatPost } from "@/modules/chat/http";
import { muteClient, listMessages, saveChatConfig } from "@/modules/chat/service";
import { makeDb } from "./helpers";

const GENERAL = "00000000-0000-4000-8000-000000000001";
let h: DbHandle;
let admin: SessionUser;
beforeAll(async () => {
  h = await makeDb();
  const [a] = await h.db.insert(users).values({ email: "adm@example.com", name: "Admin", role: "admin" }).returning();
  admin = { id: a.id, role: a.role, email: a.email, name: a.name };
  await saveChatConfig(h.db, admin, { enabled: true, requestsEnabled: true });
  const [u] = await h.db.insert(users).values({ email: "ana@example.com", name: "Ana Torres", role: "oyente" }).returning();
  await h.db.insert(spaceProfiles).values({ userId: u.id, username: "ana_t", displayName: "Ana la DJ", status: "published" });
});
afterAll(() => h.close());

const post = (guest: Awaited<ReturnType<typeof guestByToken>>, body: Record<string, unknown>, ip = "7.7.7.7") =>
  publicChatPost(h.db, { room: "general", ...body }, ip, null, guest);

describe("nombres de invitado", () => {
  it("crea el invitado y se le reconoce por su cookie, sin guardarla en claro", async () => {
    const { token, guest } = await createGuest(h.db, "Visitante Uno");
    expect(guest).toMatchObject({ nickname: "Visitante Uno" });
    expect(await guestByToken(h.db, token)).toMatchObject({ id: guest.id, nickname: "Visitante Uno" });
    expect(await guestByToken(h.db, "otra-cosa")).toBeNull();
    expect(await guestByToken(h.db, "")).toBeNull();
  });

  it("no repite un nombre ya usado, aunque cambien mayúsculas, tildes o separadores", async () => {
    await createGuest(h.db, "María José");
    for (const n of ["maria jose", "MARÍA_JOSÉ", "Maria.Jose"]) await expect(createGuest(h.db, n)).rejects.toMatchObject({ code: "name_taken" });
  });

  it("no usa el nombre de una cuenta registrada (nombre, @usuario o nombre visible)", async () => {
    for (const n of ["Ana Torres", "ana_t", "ANA LA DJ"]) await expect(createGuest(h.db, n)).rejects.toMatchObject({ code: "name_taken" });
  });

  it("rechaza nombres mal formados o que se hacen pasar por el equipo", async () => {
    for (const n of ["", "a", "x".repeat(41), "<b>hola</b>", "www.spam.com", "Moderador Oficial", "StereoFace Admin"]) await expect(createGuest(h.db, n)).rejects.toMatchObject({ code: expect.stringMatching(/bad_name|name_reserved/) });
  });

  it("el nombre se libera cuando el invitado lleva un día sin actividad", async () => {
    const t0 = new Date("2030-01-01T10:00:00Z");
    const first = await createGuest(h.db, "Efimero", t0);
    await expect(createGuest(h.db, "efimero", new Date(t0.getTime() + 60_000))).rejects.toMatchObject({ code: "name_taken" });
    expect(await guestByToken(h.db, first.token, new Date(t0.getTime() + GUEST_IDLE_MS + 1000))).toBeNull();
    await expect(createGuest(h.db, "efimero", new Date(t0.getTime() + GUEST_IDLE_MS + 1000))).resolves.toBeTruthy();
  });
});

describe("un invitado en el chat", () => {
  it("escribe texto con su nombre y el mensaje queda marcado como de invitado", async () => {
    const { guest } = await createGuest(h.db, "Texto Libre");
    const res = await post(guest, { text: "hola a todos" });
    expect(res.status).toBe(201);
    const { messages } = await listMessages(h.db, { roomId: GENERAL });
    expect(messages.at(-1)).toMatchObject({ nickname: "Texto Libre", body: "hola a todos", guest: true, role: null });
  });

  it("no puede enviar GIF, video, anuncios ni archivos: eso pide cuenta", async () => {
    const { guest } = await createGuest(h.db, "Sin Cuenta");
    for (const body of [{ gif: "u:00000000-0000-4000-8000-000000000009" }, { youtube: "https://youtu.be/dQw4w9WgXcQ" }, { text: "x", announce: true }]) {
      const res = await post(guest, body, "7.7.7.8");
      expect(res.status).toBe(401);
    }
  });

  it("sin invitado ni cuenta sigue pidiendo entrar", async () => {
    expect((await post(null, { text: "hola" })).status).toBe(401);
  });

  it("el equipo puede silenciarlo y deja de escribir", async () => {
    const { guest } = await createGuest(h.db, "Revoltoso");
    await muteClient(h.db, admin, guest.clientId, 10);
    const res = await post(guest, { text: "dos" }, "7.7.7.10");
    expect(res.status).toBe(403);
  });
});
