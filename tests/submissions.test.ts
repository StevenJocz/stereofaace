import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { DbHandle } from "@/lib/db";
import { resetRateLimits } from "@/lib/rate-limit";
import { can } from "@/lib/rbac";
import { musicSubmissions } from "@/db/schema";
import { submitHandler } from "@/modules/submissions/http";
import { createSubmission, SUBMISSION_PENDING_MAX } from "@/modules/submissions/service";
import { makeDb } from "./helpers";

let h: DbHandle;
let root: string;

const png = () => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])], "foto.png", { type: "image/png" });
const mp3 = () => new File([new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0])], "cancion.mp3", { type: "audio/mpeg" });
const fields = {
  email: "banda@example.com",
  artistName: "Los Nuevos",
  songTitle: "Primera",
  songDescription: "Nuestra primera canción.",
  bio: "Banda de Bogotá.",
  rights: "on",
};

beforeAll(async () => {
  h = await makeDb();
  root = await mkdtemp(path.join(os.tmpdir(), "subs-"));
});
afterAll(async () => {
  await h.close();
  await rm(root, { recursive: true, force: true });
});
beforeEach(async () => {
  resetRateLimits();
  await h.db.delete(musicSubmissions);
});

const count = async () => (await h.db.select().from(musicSubmissions)).length;

describe("recibir un envío", () => {
  it("guarda el envío como pendiente y los dos archivos en la carpeta privada", async () => {
    await createSubmission(h.db, { ...fields, link_instagram: "https://instagram.com/nuevos" }, { song: mp3(), photo: png() }, root);
    const [row] = await h.db.select().from(musicSubmissions);
    expect(row.status).toBe("pending");
    expect(row.links).toEqual({ instagram: "https://instagram.com/nuevos" });
    expect((await readdir(path.join(root, "submissions"))).sort()).toEqual([row.photoKey, row.songKey].sort());
  });

  it("exige aceptar los derechos, un correo válido y enlaces https", async () => {
    const files = { song: mp3(), photo: png() };
    await expect(createSubmission(h.db, { ...fields, rights: "" }, files, root)).rejects.toThrow();
    await expect(createSubmission(h.db, { ...fields, email: "no" }, files, root)).rejects.toThrow();
    await expect(createSubmission(h.db, { ...fields, link_web: "http://inseguro.example" }, files, root)).rejects.toThrow();
    expect(await count()).toBe(0);
  });

  it("rechaza un archivo que solo se llama .mp3 y una foto que no es imagen", async () => {
    const fake = new File([new Uint8Array([1, 2, 3, 4, 5])], "cancion.mp3", { type: "audio/mpeg" });
    await expect(createSubmission(h.db, fields, { song: fake, photo: png() }, root)).rejects.toThrow(/MP3/);
    await expect(createSubmission(h.db, fields, { song: mp3(), photo: new File(["hola"], "f.png", { type: "image/png" }) }, root)).rejects.toThrow();
    expect(await count()).toBe(0);
  });

  it("no admite más envíos cuando hay demasiados pendientes", async () => {
    const row = { email: "x@example.com", artistName: "X", songTitle: "S", songDescription: "d", bio: "b", photoKey: "p", photoMime: "image/png", songKey: "s", songBytes: 1 };
    await h.db.insert(musicSubmissions).values(Array.from({ length: SUBMISSION_PENDING_MAX }, () => row));
    await expect(createSubmission(h.db, fields, { song: mp3(), photo: png() }, root)).rejects.toThrow(/pendientes/);
  });
});

const request = (over: Record<string, string> = {}, headers: Record<string, string> = {}) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ ...fields, ...over })) fd.set(k, v);
  fd.set("song", mp3());
  fd.set("photo", png());
  return new Request("http://localhost:3000/api/submissions", {
    method: "POST",
    body: fd,
    headers: { origin: "http://localhost:3000", "content-length": "1000", "x-forwarded-for": "9.9.9.9", ...headers },
  });
};

describe("POST /api/submissions", () => {
  it("acepta un envío del propio sitio", async () => {
    expect((await submitHandler(h.db, request(), root)).status).toBe(201);
    expect(await count()).toBe(1);
  });

  it("rechaza otro origen, sin tamaño declarado o demasiado grande", async () => {
    expect((await submitHandler(h.db, request({}, { origin: "https://otro.example" }), root)).status).toBe(403);
    expect((await submitHandler(h.db, request({}, { "content-length": String(40 * 1024 * 1024) }), root)).status).toBe(413);
    const bare = new Request("http://localhost:3000/api/submissions", { method: "POST", headers: { origin: "http://localhost:3000" } });
    expect((await submitHandler(h.db, bare, root)).status).toBe(411);
    expect(await count()).toBe(0);
  });

  it("finge aceptar a un robot que rellena el campo trampa, sin guardar nada", async () => {
    expect((await submitHandler(h.db, request({ website: "spam" }), root)).status).toBe(201);
    expect(await count()).toBe(0);
  });

  it("permite tres envíos por IP y hora", async () => {
    for (let i = 0; i < 3; i++) expect((await submitHandler(h.db, request(), root)).status).toBe(201);
    expect((await submitHandler(h.db, request(), root)).status).toBe(429);
  });

  it("los envíos rechazados por un campo mal puesto no gastan el cupo de la hora", async () => {
    for (let i = 0; i < 5; i++) expect((await submitHandler(h.db, request({ rights: "" }), root)).status).toBe(400);
    expect((await submitHandler(h.db, request(), root)).status).toBe(201);
  });

  it("dice qué campo falla", async () => {
    const res = await submitHandler(h.db, request({ email: "no" }), root);
    expect(res.status).toBe(400);
    expect(Object.keys((await res.json()).fields)).toContain("email");
  });
});

describe("permisos de envíos", () => {
  it("revisan la administración y los locutores; nadie más", () => {
    for (const role of ["superadmin", "admin", "locutor"] as const) expect(can(role, "submission:review")).toBe(true);
    for (const role of ["editor", "redactor", "colaborador", "oyente"] as const) expect(can(role, "submission:read")).toBe(false);
  });
});
