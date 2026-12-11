import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbHandle } from "@/lib/db";
import { users } from "@/db/schema";
import type { SessionUser } from "@/modules/users/auth";
import { parseYoutubeId, prepareMedia, readChatMedia } from "@/modules/chat/attachments";
import { block } from "@/modules/chat/blocks";
import { deleteMessage, listMessages, postMessage, saveChatConfig, setSpeakersOnly } from "@/modules/chat/service";
import { makeDb } from "./helpers";

const GENERAL = "00000000-0000-4000-8000-000000000001";
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const WEBM = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0]);

let h: DbHandle;
let root: string;
let admin: SessionUser, ana: SessionUser, beto: SessionUser;
let n = 0;
const mk = async (role: SessionUser["role"] = "oyente"): Promise<SessionUser> => {
  const name = `ad${++n}`;
  const [u] = await h.db.insert(users).values({ email: `${name}@example.com`, name, role }).returning();
  return { id: u.id, role: u.role, email: u.email, name };
};
const as = (u: SessionUser) => ({ clientId: `u${u.id.replace(/-/g, "")}`, nickname: u.name, userId: u.id, roomId: GENERAL });

beforeAll(async () => {
  h = await makeDb();
  root = await mkdtemp(path.join(tmpdir(), "sf-adjuntos-"));
  [admin, ana, beto] = [await mk("admin"), await mk(), await mk()];
  await saveChatConfig(h.db, admin, { enabled: true, requestsEnabled: true });
});
afterAll(async () => {
  await h.close();
  await rm(root, { recursive: true, force: true });
});

describe("enlaces de YouTube", () => {
  it("saca el id de las formas habituales", () => {
    const id = "dQw4w9WgXcQ";
    for (const u of [`https://www.youtube.com/watch?v=${id}`, `https://youtu.be/${id}?t=5`, `https://m.youtube.com/watch?v=${id}&list=x`, `https://www.youtube.com/shorts/${id}`, `https://www.youtube.com/embed/${id}`, `youtube.com/watch?v=${id}`]) {
      expect(parseYoutubeId(u)).toBe(id);
    }
  });
  it("rechaza otros sitios, ids malos y trucos", () => {
    for (const u of ["https://vimeo.com/123", "https://evil.com/watch?v=dQw4w9WgXcQ", "https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ", "https://www.youtube.com/watch?v=corto", "javascript:alert(1)", "", "dQw4w9WgXcQ"]) {
      expect(parseYoutubeId(u)).toBeNull();
    }
  });
});

describe("archivos de mensajes", () => {
  it("valida por contenido, no por lo que dice el navegador", async () => {
    await expect(prepareMedia("img", new File([PNG], "a.png", { type: "image/png" }))).resolves.toMatchObject({ kind: "img", mime: "image/png" });
    await expect(prepareMedia("draw", new File([PNG], "d.png", { type: "image/png" }))).resolves.toMatchObject({ kind: "draw", mime: "image/png" });
    await expect(prepareMedia("img", new File(["<svg/>"], "a.png", { type: "image/png" }))).rejects.toMatchObject({ code: "bad_media" });
    await expect(prepareMedia("voice", new File([WEBM], "v.webm", { type: "audio/webm" }))).resolves.toMatchObject({ kind: "voice", mime: "audio/webm" });
    await expect(prepareMedia("voice", new File(["MZ nada de audio"], "v.webm", { type: "audio/webm" }))).rejects.toMatchObject({ code: "bad_media" });
    await expect(prepareMedia("voice", new File([PNG], "v.png", { type: "image/png" }))).rejects.toMatchObject({ code: "bad_media" });
  });
  it("respeta los tamaños máximos", async () => {
    await expect(prepareMedia("img", new File([new Uint8Array(1_900_000)], "a.png", { type: "image/png" }))).rejects.toMatchObject({ code: "media_too_big" });
    const big = new Uint8Array(1_500_001);
    big.set(WEBM);
    await expect(prepareMedia("voice", new File([big], "v.webm", { type: "audio/webm" }))).rejects.toMatchObject({ code: "media_too_big" });
  });
});

describe("mensajes con adjunto", () => {
  it("publica un video de YouTube sin texto y lo devuelve en la lista", async () => {
    const m = await postMessage(h.db, { ...as(ana), attachment: { kind: "yt", videoId: "dQw4w9WgXcQ" } });
    expect(m).toMatchObject({ body: null, attachment: "yt:dQw4w9WgXcQ" });
    const { messages } = await listMessages(h.db, { roomId: GENERAL });
    expect(messages.at(-1)?.attachment).toBe("yt:dQw4w9WgXcQ");
  });

  it("guarda la imagen y solo la sirve mientras el mensaje existe", async () => {
    const media = await prepareMedia("img", new File([PNG], "a.png", { type: "image/png" }));
    const m = await postMessage(h.db, { ...as(ana), text: "mira", attachment: { ...media, root } });
    const id = m.attachment!.split(":")[1];
    expect(m.attachment).toMatch(/^img:[0-9a-f-]{36}$/);
    const got = await readChatMedia(h.db, id, beto.id, root);
    expect(got?.mime).toBe("image/png");
    expect(Array.from(got!.bytes)).toEqual(Array.from(PNG));
    await deleteMessage(h.db, admin, m.id);
    expect(await readChatMedia(h.db, id, beto.id, root)).toBeNull();
  });

  it("no la sirve a quien bloqueó a su autor, ni con un id inventado", async () => {
    const media = await prepareMedia("voice", new File([WEBM], "v.webm", { type: "audio/webm" }));
    const m = await postMessage(h.db, { ...as(ana), attachment: { ...media, root } });
    const id = m.attachment!.split(":")[1];
    expect(m.attachment).toMatch(/^voice:/);
    expect((await readChatMedia(h.db, id, beto.id, root))?.mime).toBe("audio/webm");
    await block(h.db, beto.id, { message: m.id });
    expect(await readChatMedia(h.db, id, beto.id, root)).toBeNull();
    expect(await readChatMedia(h.db, "no-es-un-id", null, root)).toBeNull();
    expect(await readChatMedia(h.db, "00000000-0000-4000-8000-0000000000ff", null, root)).toBeNull();
  });

  it("aplica las mismas reglas que un mensaje: solo altavoces", async () => {
    await setSpeakersOnly(h.db, admin, true, GENERAL);
    const media = await prepareMedia("img", new File([PNG], "a.png", { type: "image/png" }));
    await expect(postMessage(h.db, { ...as(beto), attachment: { ...media, root } })).rejects.toMatchObject({ code: "chat_restricted" });
    await expect(postMessage(h.db, { ...as(beto), attachment: { kind: "yt", videoId: "dQw4w9WgXcQ" } })).rejects.toMatchObject({ code: "chat_restricted" });
    await setSpeakersOnly(h.db, admin, false, GENERAL);
  });
});
