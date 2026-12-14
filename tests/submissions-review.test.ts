import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { DbHandle } from "@/lib/db";
import { artists, media, musicSubmissions, radioPrograms, users } from "@/db/schema";
import { saveStudioConfig } from "@/modules/studio/settings";
import { createSubmission } from "@/modules/submissions/service";
import { acceptSubmission, listSubmissions, rejectSubmission, reviewOptions, submissionFile } from "@/modules/submissions/review";
import type { Mail } from "@/modules/spaces/mailer";
import { makeDb } from "./helpers";

let h: DbHandle;
let root: string;
let admin: { id: string; role: "admin" };
let dj: { id: string; role: "locutor" };
let editor: { id: string; role: "editor" };
let program: string;
let calls: { method: string; url: string; body: Record<string, unknown> | null }[];
let playlists: { id: number; name: string }[];
let failUpload: boolean;
let mails: Mail[];

const azura: typeof fetch = async (input, init) => {
  const url = String(input).replace(/^.*\/api\/station\/[^/]+/, "");
  const method = init?.method ?? "GET";
  const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : null;
  calls.push({ method, url, body });
  if (url === "/playlists" && method === "POST") playlists.push({ id: 50, name: String(body!.name) });
  if (url === "/playlists" && method === "GET") return Response.json(playlists);
  if (url === "/files" && method === "POST" && failUpload) return new Response("no", { status: 500 });
  if (url === "/files" && method === "GET") {
    const up = calls.find((c) => c.method === "POST" && c.url === "/files");
    return Response.json([{ id: 7, path: up?.body?.path }]);
  }
  return Response.json({});
};
const deps = () => ({ fetchImpl: azura, mediaRoot: root, mailer: { configured: true, send: async (m: Mail) => void mails.push(m) } });

const png = () => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])], "f.png", { type: "image/png" });
const mp3 = () => new File([new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0])], "c.mp3", { type: "audio/mpeg" });
const send = () =>
  createSubmission(
    h.db,
    { email: "banda@example.com", artistName: "Los Nuevos", songTitle: "Primera", songDescription: "d", bio: "Bio.", rights: "on", link_web: "https://nuevos.example" },
    { song: mp3(), photo: png() },
    root,
  );
const row = async (id: string) => (await h.db.select().from(musicSubmissions).where(eq(musicSubmissions.id, id)))[0];
const stored = () => readdir(path.join(root, "submissions"));

beforeAll(async () => {
  h = await makeDb();
  root = await mkdtemp(path.join(os.tmpdir(), "subr-"));
  const rows = await h.db
    .insert(users)
    .values([
      { email: "a@example.com", name: "Admin", role: "admin" },
      { email: "dj@example.com", name: "DJ", role: "locutor", djUsername: "dj1" },
      { email: "e@example.com", name: "Editor", role: "editor" },
    ])
    .returning();
  admin = { id: rows[0].id, role: "admin" };
  dj = { id: rows[1].id, role: "locutor" };
  editor = { id: rows[2].id, role: "editor" };
  await saveStudioConfig(h.db, admin, { baseUrl: "https://radio.example.com", stationId: "st", apiKey: "clave" });
  const programs = await h.db
    .insert(radioPrograms)
    .values([
      { slug: "noche", name: "Noche", djUsername: "dj1", playlistId: 9 },
      { slug: "otro", name: "Otro", djUsername: "dj2", playlistId: 10 },
      { slug: "sin-lista", name: "Sin lista", djUsername: "dj1" },
    ])
    .returning();
  program = programs[0].id;
});
afterAll(async () => {
  await h.close();
  await rm(root, { recursive: true, force: true });
});
beforeEach(async () => {
  await h.db.delete(musicSubmissions);
  await h.db.delete(artists);
  await rm(path.join(root, "submissions"), { recursive: true, force: true });
  calls = [];
  mails = [];
  playlists = [];
  failUpload = false;
});

describe("aceptar un envío", () => {
  it("sube la canción, la pone en Emergentes y en el programa, crea la ficha y avisa", async () => {
    const { id } = await send();
    const result = await acceptSubmission(h.db, admin, id, { artistId: "new", programId: program, genreIds: [] }, deps());
    expect(result).toEqual({ mailed: true, email: "banda@example.com" });

    const upload = calls.find((c) => c.method === "POST" && c.url === "/files")!;
    expect(upload.body!.path).toMatch(/^Emergentes\/Los Nuevos - Primera .{8}\.mp3$/);
    expect(calls.find((c) => c.url === "/files/batch")!.body).toEqual({ do: "playlist", files: [upload.body!.path], dirs: [], playlists: [50, 9] });
    expect(calls.find((c) => c.url === "/file/7")!.body).toEqual({ title: "Primera", artist: "Los Nuevos" });

    const [artist] = await h.db.select().from(artists);
    expect(artist).toMatchObject({ name: "Los Nuevos", slug: "los-nuevos", bio: "Bio.", links: { web: "https://nuevos.example" } });
    const [photo] = await h.db.select().from(media).where(eq(media.id, artist.photoId!));
    expect(photo.license).toMatch(/Autorizada/);
    expect(await row(id)).toMatchObject({ status: "accepted", artistId: artist.id, reviewedBy: admin.id });
    expect(await stored()).toEqual([]);
    expect(mails[0].to).toBe("banda@example.com");
  });

  it("con un artista existente no toca su ficha ni crea otra", async () => {
    const [known] = await h.db.insert(artists).values({ name: "Los Nuevos", slug: "los-nuevos", bio: "Original" }).returning();
    const { id } = await send();
    await acceptSubmission(h.db, admin, id, { artistId: known.id, genreIds: [] }, deps());
    const all = await h.db.select().from(artists);
    expect(all).toHaveLength(1);
    expect(all[0].bio).toBe("Original");
    expect(calls.find((c) => c.url === "/files/batch")!.body!.playlists).toEqual([50]);
  });

  it("si AzuraCast falla vuelve a pendiente, sin publicar nada ni borrar archivos", async () => {
    failUpload = true;
    const { id } = await send();
    await expect(acceptSubmission(h.db, admin, id, { artistId: "new", genreIds: [] }, deps())).rejects.toThrow(/AzuraCast/);
    expect((await row(id)).status).toBe("pending");
    expect(await h.db.select().from(artists)).toEqual([]);
    expect(await stored()).toHaveLength(2);
    expect(mails).toEqual([]);
  });

  it("dos personas a la vez: solo una lo acepta", async () => {
    const { id } = await send();
    const results = await Promise.allSettled([1, 2].map(() => acceptSubmission(h.db, admin, id, { artistId: "new", genreIds: [] }, deps())));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await h.db.select().from(artists)).toHaveLength(1);
  });

  it("sin correo configurado guarda la decisión y no dice que avisó", async () => {
    const { id } = await send();
    const res = await acceptSubmission(h.db, admin, id, { artistId: "new", genreIds: [] }, { ...deps(), mailer: { configured: false, send: async () => undefined } });
    expect(res.mailed).toBe(false);
    expect((await row(id)).status).toBe("accepted");
  });

  it("un locutor solo puede elegir sus programas, y solo los que tienen lista", async () => {
    expect((await reviewOptions(h.db, dj)).programs.map((p) => p.name)).toEqual(["Noche"]);
    expect((await reviewOptions(h.db, admin)).programs.map((p) => p.name)).toEqual(["Noche", "Otro"]);
    const { id } = await send();
    const [other] = await h.db.select().from(radioPrograms).where(eq(radioPrograms.slug, "otro"));
    await expect(acceptSubmission(h.db, dj, id, { artistId: "new", programId: other.id, genreIds: [] }, deps())).rejects.toThrow(/programa/);
    expect((await row(id)).status).toBe("pending");
  });
});

describe("rechazar y consultar", () => {
  it("rechazar borra los archivos, guarda el motivo y avisa", async () => {
    const { id } = await send();
    await rejectSubmission(h.db, dj, id, "Audio saturado", deps());
    expect(await row(id)).toMatchObject({ status: "rejected", rejectReason: "Audio saturado" });
    expect(await stored()).toEqual([]);
    expect(mails[0].text).toContain("Audio saturado");
    await expect(rejectSubmission(h.db, dj, id, "", deps())).rejects.toThrow();
  });

  it("sin permiso no se lista, no se escucha ni se decide", async () => {
    const { id } = await send();
    for (const actor of [null, editor]) {
      await expect(listSubmissions(h.db, actor, "pending")).rejects.toThrow(/denegado/);
      await expect(submissionFile(h.db, actor, id, "song", root)).rejects.toThrow(/denegado/);
      await expect(rejectSubmission(h.db, actor, id, "", deps())).rejects.toThrow(/denegado/);
    }
    expect((await submissionFile(h.db, dj, id, "song", root))?.mime).toBe("audio/mpeg");
  });
});
