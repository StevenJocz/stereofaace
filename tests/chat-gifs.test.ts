import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { DbHandle } from "@/lib/db";
import { resetRateLimits } from "@/lib/rate-limit";
import type { SessionUser } from "@/modules/users/auth";
import { spaceAssets, spaceProfiles, users } from "@/db/schema";
import { seedBase } from "@/db/seed-base";
import { registerListener } from "@/modules/spaces/accounts";
import { readSpaceAsset } from "@/modules/spaces/assets";
import { saveChatConfig } from "@/modules/chat/service";
import { publicChatPost, userGifsHandler } from "@/modules/chat/http";
import { MAX_GIF_BYTES, MAX_USER_GIFS, flagUserGif, gifUsable, listSharedGifs, listUserGifs, uploadUserGif, validateGifBytes } from "@/modules/chat/user-gifs";
import { ForbiddenError, type Actor } from "@/lib/rbac";
import { makeDb } from "./helpers";

// GIF89a de 1×1 px válido.
const TINY = Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0x80, 0, 0, 0, 0, 0, 255, 255, 255, 0x21, 0xf9, 4, 1, 0, 0, 0, 0, 0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 1, 0, 0x3b]);
const gifFile = (bytes: Uint8Array = TINY, name = "a.gif") => new File([bytes as BlobPart], name, { type: "image/gif" });
const ORIGIN = "http://localhost:3000";
const MAIL = { mailer: { configured: false, send: async () => undefined }, siteUrl: ORIGIN };

let h: DbHandle;
let root: string;
let n = 0;
async function person(display = "Persona") {
  const username = `gif${++n}`;
  const r = await registerListener(h.db, { email: `${username}@example.com`, password: "una-clave-larga-123", username }, MAIL);
  await h.db.update(spaceProfiles).set({ displayName: display }).where(eq(spaceProfiles.userId, r.userId));
  const session: SessionUser = { id: r.userId, role: "oyente", email: `${username}@example.com`, name: username };
  return { id: r.userId, username, session };
}

beforeAll(async () => {
  h = await makeDb();
  await seedBase(h.db);
  root = mkdtempSync(path.join(tmpdir(), "sf-gifs-"));
  const [u] = await h.db.insert(users).values({ email: "dj@example.com", name: "dj", role: "locutor" }).returning();
  await saveChatConfig(h.db, { id: u.id, role: "locutor" }, { enabled: true, requestsEnabled: true });
});
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
  return h.close();
});

describe("validación de un GIF por su contenido", () => {
  it("acepta un GIF válido y rechaza lo demás", () => {
    expect(validateGifBytes(TINY)).toMatchObject({ ok: true, width: 1, height: 1 });
    expect(validateGifBytes(new TextEncoder().encode("<script>alert(1)</script> no soy un gif"))).toMatchObject({ ok: false });
    expect(validateGifBytes(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, ...Array(20).fill(0)]))).toMatchObject({ ok: false }); // un JPG con otro nombre
    expect(validateGifBytes(TINY.slice(0, TINY.length - 1))).toMatchObject({ ok: false, message: expect.stringMatching(/incompleto/i) }); // sin terminador
    const huge = Uint8Array.from(TINY);
    huge[6] = 0x59; // 601 px de ancho
    huge[7] = 0x02;
    expect(validateGifBytes(huge)).toMatchObject({ ok: false, message: expect.stringMatching(/600/) });
    expect(validateGifBytes(new Uint8Array(MAX_GIF_BYTES + 1))).toMatchObject({ ok: false });
  });
});

describe("subir y usar un GIF propio", () => {
  it("lo sube, lo lista, lo sirve (aunque el Space sea borrador) y cualquier persona con cuenta puede usarlo", async () => {
    const ana = await person("Ana");
    const beto = await person("Beto");
    const g = await uploadUserGif(h.db, ana.id, root, gifFile());
    expect((await listUserGifs(h.db, ana.id)).map((x) => x.key)).toEqual([g.key]);
    expect(await gifUsable(h.db, g.key)).toBe(true);
    const img = await readSpaceAsset(h.db, root, g.key.slice(2), null);
    expect(img?.mime).toBe("image/gif");
    // La comunidad lo ve (a la dueña no le sale repetido), y Beto lo puede enviar.
    expect((await listSharedGifs(h.db, beto.id)).map((x) => x.key)).toContain(g.key);
    expect((await listSharedGifs(h.db, ana.id)).map((x) => x.key)).not.toContain(g.key);
    resetRateLimits();
    const deAna = await publicChatPost(h.db, { gif: g.key }, "1.1.1.1", ana.session);
    expect(deAna.status).toBe(201);
    resetRateLimits();
    const deBeto = await publicChatPost(h.db, { gif: g.key }, "1.1.1.2", beto.session);
    expect(deBeto.status).toBe(201);
    expect((await deBeto.json()).message).toMatchObject({ gif: g.key, nickname: "Beto" });
    // Un GIF que no existe o con clave rara sigue siendo rechazado, y sin sesión no se envía nada.
    resetRateLimits();
    expect((await publicChatPost(h.db, { gif: "u:00000000-0000-4000-8000-000000000000" }, "1.1.1.3", beto.session)).status).toBe(400);
    resetRateLimits();
    expect((await publicChatPost(h.db, { gif: "u:no-es-un-uuid" }, "1.1.1.4", beto.session)).status).toBe(400);
    expect((await publicChatPost(h.db, { gif: g.key }, "1.1.1.5", null)).status).toBe(401);
  });

  it("no acepta archivos que no son GIF, ni los de más de 2 MB, ni sin Space; máximo 12", async () => {
    const c = await person();
    await expect(uploadUserGif(h.db, c.id, root, gifFile(new TextEncoder().encode("<svg onload=alert(1)>"), "x.gif"))).rejects.toMatchObject({ code: "bad_image" });
    await expect(uploadUserGif(h.db, c.id, root, gifFile(new Uint8Array(MAX_GIF_BYTES + 1)))).rejects.toMatchObject({ code: "image_too_big" });
    const [sinSpace] = await h.db.insert(users).values({ email: "sin@example.com", name: "Sin", role: "colaborador" }).returning();
    await expect(uploadUserGif(h.db, sinSpace.id, root, gifFile())).rejects.toMatchObject({ code: "no_profile" });
    for (let i = 0; i < MAX_USER_GIFS; i++) await uploadUserGif(h.db, c.id, root, gifFile());
    await expect(uploadUserGif(h.db, c.id, root, gifFile())).rejects.toMatchObject({ code: "gallery_full" });
  });

  it("si la administración marca el GIF, deja de servirse y de poder enviarse", async () => {
    const d = await person();
    const g = await uploadUserGif(h.db, d.id, root, gifFile());
    await h.db.update(spaceAssets).set({ status: "flagged" }).where(eq(spaceAssets.storageKey, g.key.slice(2)));
    expect(await readSpaceAsset(h.db, root, g.key.slice(2), null)).toBeNull();
    expect(await gifUsable(h.db, g.key)).toBe(false);
  });

  it("la ruta HTTP exige sesión y rechaza un cuerpo que no es multipart", async () => {
    const e = await person();
    const get = (user: SessionUser | null) => userGifsHandler(h.db, user, new Request(`${ORIGIN}/api/chat/gifs`), root);
    expect((await get(null)).status).toBe(401);
    expect((await get(e.session)).status).toBe(200);
    const bad = await userGifsHandler(h.db, e.session, new Request(`${ORIGIN}/api/chat/gifs`, { method: "POST", headers: { origin: ORIGIN, "content-length": "10", "content-type": "text/plain" }, body: "hola mundo" }), root);
    expect(bad.status).toBe(400);
    const otroOrigen = await userGifsHandler(h.db, e.session, new Request(`${ORIGIN}/api/chat/gifs`, { method: "POST", headers: { origin: "https://evil.example" } }), root);
    expect(otroOrigen.status).toBe(403);
  });
});

describe("moderación de los GIF de la comunidad", () => {
  it("el equipo puede quitar un GIF: deja de verse, de servirse y de poder enviarse; el resto de personas no puede", async () => {
    const h1 = await person("Hugo");
    const g = await uploadUserGif(h.db, h1.id, root, gifFile());
    const dj: Actor = { id: (await h.db.select().from(users).where(eq(users.email, "dj@example.com")))[0].id, role: "locutor" };
    const oyente: Actor = { id: h1.id, role: "oyente" };
    await expect(flagUserGif(h.db, oyente, g.key)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(flagUserGif(h.db, null, g.key)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(flagUserGif(h.db, dj, "u:00000000-0000-4000-8000-000000000000")).rejects.toMatchObject({ code: "not_found" });
    await flagUserGif(h.db, dj, g.key);
    expect(await gifUsable(h.db, g.key)).toBe(false);
    expect(await readSpaceAsset(h.db, root, g.key.slice(2), null)).toBeNull();
    expect((await listSharedGifs(h.db, (await person()).id)).map((x) => x.key)).not.toContain(g.key);
  });
});

describe("nombre visible y chulo", () => {
  it("el chat muestra el nombre visible del Space, y el chulo si el equipo lo dio", async () => {
    const f = await person("Fernanda Ríos");
    resetRateLimits();
    expect((await (await publicChatPost(h.db, { text: "hola" }, "2.2.2.1", f.session)).json()).message).toMatchObject({ nickname: "Fernanda Ríos", verified: false });
    await h.db.update(spaceProfiles).set({ badgeVerifiedAt: new Date() }).where(eq(spaceProfiles.userId, f.id));
    resetRateLimits();
    const j = await (await publicChatPost(h.db, { text: "otra" }, "2.2.2.2", f.session)).json();
    expect(j.message).toMatchObject({ nickname: "Fernanda Ríos", verified: true });
  });
  it("caracteres raros del nombre se limpian; si no queda nada útil, usa el @usuario", async () => {
    const g = await person("😀😀");
    resetRateLimits();
    const j = await (await publicChatPost(h.db, { text: "hey" }, "2.2.2.3", g.session)).json();
    expect(j.message.nickname).toBe(g.username);
  });
});

