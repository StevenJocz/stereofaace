import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbHandle } from "@/lib/db";
import { users } from "@/db/schema";
import type { SessionUser } from "@/modules/users/auth";
import { flagSticker, listStickers, MAX_USER_STICKERS, readSticker, removeSticker, setFavorite, uploadSticker, validateStickerBytes } from "@/modules/chat/stickers";
import { listMessages, postMessage, saveChatConfig } from "@/modules/chat/service";
import { createGuest } from "@/modules/chat/guests";
import { publicChatPost, stickerGetHandler, stickersHandler } from "@/modules/chat/http";
import { makeDb } from "./helpers";

const GENERAL = "00000000-0000-4000-8000-000000000001";
const u16 = (n: number) => [n & 255, (n >> 8) & 255];
const u32be = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const png = (w: number, h: number, pad = 0) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, ...ascii("IHDR"), ...u32be(w), ...u32be(h), 8, 6, 0, 0, 0, 0, 0, 0, 0, ...new Array(pad).fill(0), 0, 0, 0, 0, ...ascii("IEND"), 0, 0, 0, 0]);
const gif = (w: number, h: number) => new Uint8Array([...ascii("GIF89a"), ...u16(w), ...u16(h), 0, 0, 0, 0x3b]);
const webpX = (w: number, h: number, animated: boolean) => {
  const body = [...ascii("VP8X"), 10, 0, 0, 0, animated ? 0x02 : 0, 0, 0, 0, (w - 1) & 255, ((w - 1) >> 8) & 255, ((w - 1) >> 16) & 255, (h - 1) & 255, ((h - 1) >> 8) & 255, ((h - 1) >> 16) & 255];
  return new Uint8Array([...ascii("RIFF"), body.length + 4, 0, 0, 0, ...ascii("WEBP"), ...body]);
};
const file = (b: Uint8Array, name = "s.bin") => new File([b as BlobPart], name);

let h: DbHandle;
let root: string;
let admin: SessionUser, ana: SessionUser, beto: SessionUser, loc: SessionUser;
let n = 0;
const mk = async (role: SessionUser["role"] = "oyente"): Promise<SessionUser> => {
  const name = `st${++n}`;
  const [u] = await h.db.insert(users).values({ email: `${name}@example.com`, name, role }).returning();
  return { id: u.id, role: u.role, email: u.email, name };
};
beforeAll(async () => {
  h = await makeDb();
  root = await mkdtemp(path.join(tmpdir(), "sf-stickers-"));
  [admin, ana, beto, loc] = [await mk("admin"), await mk(), await mk(), await mk("locutor")];
  await saveChatConfig(h.db, admin, { enabled: true, requestsEnabled: true });
});
afterAll(async () => {
  await h.close();
  await rm(root, { recursive: true, force: true });
});

describe("validación por contenido", () => {
  it("reconoce PNG, GIF y WebP (animado o no) con sus medidas", () => {
    expect(validateStickerBytes(png(200, 120))).toMatchObject({ ok: true, mime: "image/png", width: 200, height: 120, animated: false });
    expect(validateStickerBytes(gif(100, 80))).toMatchObject({ ok: true, mime: "image/gif", width: 100, height: 80 });
    expect(validateStickerBytes(webpX(512, 256, true))).toMatchObject({ ok: true, mime: "image/webp", width: 512, height: 256, animated: true });
    expect(validateStickerBytes(webpX(64, 64, false))).toMatchObject({ ok: true, animated: false });
  });
  it("rechaza lo que no es imagen, SVG/HTML disfrazado, vacío y lo demasiado grande", () => {
    for (const bad of [new Uint8Array(0), new Uint8Array(ascii("<svg xmlns='x'><script>1</script></svg>")), new Uint8Array(ascii("<html></html>")), new Uint8Array(ascii("MZ......"))]) expect(validateStickerBytes(bad).ok).toBe(false);
    expect(validateStickerBytes(png(513, 100))).toMatchObject({ ok: false });
    expect(validateStickerBytes(png(0, 10))).toMatchObject({ ok: false });
    expect(validateStickerBytes(png(100, 100, 600_000))).toMatchObject({ ok: false });
  });
});

describe("stickers favoritos", () => {
  let sticker: { id: string };
  it("lo que subes queda en tus favoritos y no hay banco público", async () => {
    sticker = await uploadSticker(h.db, ana.id, root, file(webpX(256, 256, true), "gato.webp"), "gato");
    expect(sticker).toMatchObject({ mine: true, favorite: true, animated: true });
    expect((await listStickers(h.db, ana.id)).favorites.map((s) => s.id)).toEqual([sticker.id]);
    expect((await listStickers(h.db, beto.id)).favorites).toHaveLength(0);
    expect(Object.keys(await listStickers(h.db, beto.id))).toEqual(["favorites"]);
    expect((await readSticker(h.db, sticker.id, root))?.mime).toBe("image/webp");
  });
  it("guardas el de otra persona (lo viste en el chat) y lo quitas; cada quien tiene los suyos", async () => {
    await setFavorite(h.db, beto.id, sticker.id, true);
    await setFavorite(h.db, beto.id, sticker.id, true);
    expect((await listStickers(h.db, beto.id)).favorites).toMatchObject([{ id: sticker.id, mine: false, favorite: true }]);
    await setFavorite(h.db, beto.id, sticker.id, false);
    expect((await listStickers(h.db, beto.id)).favorites).toHaveLength(0);
    expect((await listStickers(h.db, ana.id)).favorites).toHaveLength(1);
    await expect(setFavorite(h.db, beto.id, "00000000-0000-4000-8000-0000000000aa", true)).rejects.toMatchObject({ code: "not_found" });
  });
  it("se envía en el chat y llega como adjunto", async () => {
    await setFavorite(h.db, beto.id, sticker.id, true);
    await postMessage(h.db, { clientId: `u${beto.id.replace(/-/g, "")}`, nickname: "beto", userId: beto.id, roomId: GENERAL, attachment: { kind: "sticker", id: sticker.id } });
    expect((await listMessages(h.db, { roomId: GENERAL })).messages.at(-1)).toMatchObject({ body: null, attachment: `sticker:${sticker.id}` });
    await expect(postMessage(h.db, { clientId: `u${beto.id.replace(/-/g, "")}`, nickname: "beto", userId: beto.id, roomId: GENERAL, attachment: { kind: "sticker", id: "00000000-0000-4000-8000-0000000000bb" } })).rejects.toMatchObject({ code: "bad_media" });
  });
  it("solo el dueño borra el suyo; se va también de los favoritos de los demás", async () => {
    await expect(removeSticker(h.db, beto.id, root, sticker.id)).rejects.toMatchObject({ code: "not_found" });
    await removeSticker(h.db, ana.id, root, sticker.id);
    expect(await readSticker(h.db, sticker.id, root)).toBeNull();
    expect((await listStickers(h.db, beto.id)).favorites).toHaveLength(0);
  });
  it("el equipo puede retirar uno: deja de verse, de enviarse y de salir en favoritos", async () => {
    const s = await uploadSticker(h.db, ana.id, root, file(png(100, 100)), "malo");
    await expect(flagSticker(h.db, { id: beto.id, role: beto.role }, s.id)).rejects.toBeTruthy();
    await flagSticker(h.db, { id: loc.id, role: loc.role }, s.id);
    expect(await readSticker(h.db, s.id, root)).toBeNull();
    expect((await listStickers(h.db, ana.id)).favorites.map((x) => x.id)).not.toContain(s.id);
    await expect(postMessage(h.db, { clientId: `u${beto.id.replace(/-/g, "")}`, nickname: "beto", userId: beto.id, roomId: GENERAL, attachment: { kind: "sticker", id: s.id } })).rejects.toMatchObject({ code: "bad_media" });
  });
  it("rechaza archivos falsos y respeta el tope por persona", async () => {
    await expect(uploadSticker(h.db, ana.id, root, file(new Uint8Array(ascii("<svg></svg>"))), "x")).rejects.toMatchObject({ code: "bad_media" });
    const pep = await mk();
    for (let i = 0; i < MAX_USER_STICKERS; i++) await uploadSticker(h.db, pep.id, root, file(png(32 + i, 32)), `s${i}`);
    await expect(uploadSticker(h.db, pep.id, root, file(png(99, 99)), "uno más")).rejects.toMatchObject({ code: "gallery_full" });
  });
});

describe("por HTTP", () => {
  const origin = { origin: "http://localhost", host: "localhost" };
  const upload = (user: SessionUser | null, bytes: Uint8Array, name = "a.png") => {
    const fd = new FormData();
    fd.append("file", file(bytes, name));
    return stickersHandler(h.db, user, new Request("http://localhost/api/chat/stickers", { method: "POST", headers: { ...origin, "content-length": String(bytes.byteLength + 200) }, body: fd }), root);
  };
  it("sin cuenta no se lista ni se sube (401)", async () => {
    expect((await stickersHandler(h.db, null, new Request("http://localhost/api/chat/stickers"), root)).status).toBe(401);
    expect((await upload(null, png(40, 40))).status).toBe(401);
  });
  it("sube un sticker, se sirve con cabeceras seguras y queda en sus favoritos", async () => {
    const r = await upload(ana, png(48, 48));
    expect(r.status).toBe(201);
    const { sticker } = (await r.json()) as { sticker: { id: string } };
    const got = await stickerGetHandler(h.db, sticker.id, root);
    expect(got.status).toBe(200);
    expect(got.headers.get("content-type")).toBe("image/png");
    expect(got.headers.get("x-content-type-options")).toBe("nosniff");
    expect(got.headers.get("content-security-policy")).toContain("sandbox");
    const mine = (await (await stickersHandler(h.db, ana, new Request("http://localhost/api/chat/stickers"), root)).json()) as { favorites: { id: string }[] };
    expect(mine.favorites.map((s) => s.id)).toContain(sticker.id);
    const theirs = (await (await stickersHandler(h.db, beto, new Request("http://localhost/api/chat/stickers"), root)).json()) as { favorites: { id: string }[] };
    expect(theirs.favorites.map((s) => s.id)).not.toContain(sticker.id);
    expect((await stickerGetHandler(h.db, "no-existe", root)).status).toBe(404);
  });
  it("rechaza un archivo que no es imagen y exige el mismo origen", async () => {
    expect((await upload(ana, new Uint8Array(ascii("<svg onload=alert(1)>")), "x.svg")).status).toBe(400);
    const fd = new FormData();
    fd.append("file", file(png(40, 40)));
    const r = await stickersHandler(h.db, ana, new Request("http://localhost/api/chat/stickers", { method: "POST", headers: { origin: "http://evil.example", host: "localhost", "content-length": "400" }, body: fd }), root);
    expect(r.status).toBe(403);
  });
  it("un invitado no puede enviar stickers (401)", async () => {
    const { guest } = await createGuest(h.db, "Visitante Sticker");
    const s = await uploadSticker(h.db, ana.id, root, file(png(50, 50)), "p");
    const r = await publicChatPost(h.db, { room: "general", sticker: s.id }, "5.5.5.5", null, guest);
    expect(r.status).toBe(401);
  });
});
