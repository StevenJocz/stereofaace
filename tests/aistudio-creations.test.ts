import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { DbHandle } from "@/lib/db";
import { ForbiddenError, type Actor } from "@/lib/rbac";
import { aiAssets, aiJobs, users } from "@/db/schema";
import { approveAsset } from "@/modules/aistudio/approval";
import { createBrand, deleteBrand, listBrands, updateBrand } from "@/modules/aistudio/brands";
import type { ExportSettings } from "@/modules/aistudio/config";
import { deleteCreation, saveCreation } from "@/modules/aistudio/creations";
import { encodeWav, makePcm } from "@/modules/aistudio/dsp";
import { listJobs } from "@/modules/aistudio/jobs";
import { listVoices } from "@/modules/aistudio/voices";
import { makeDb } from "./helpers";

let db: DbHandle, root: string, dest: string, admin: Actor, editor: Actor;

const wavFile = (seconds = 1) => new File([encodeWav(makePcm(48000, 2, seconds), 24) as BlobPart], "x.wav", { type: "audio/wav" });
const mp3File = () => new File([new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0, ...new Array(500).fill(1)])], "x.mp3", { type: "audio/mpeg" });
const mkUser = async (role: Actor["role"], n: string): Promise<Actor> => {
  const [u] = await db.db.insert(users).values({ email: `${n}@example.com`, name: n, role }).returning();
  return { id: u!.id, role: u!.role };
};

beforeAll(async () => {
  process.env.AI_STUDIO_ENABLED = "1";
  db = await makeDb();
  root = await mkdtemp(path.join(tmpdir(), "sf-cr-root-"));
  dest = await mkdtemp(path.join(tmpdir(), "sf-cr-dest-"));
  admin = await mkUser("admin", "adm3");
  editor = await mkUser("editor", "ed3");
});
afterAll(async () => {
  await rm(root, { recursive: true, force: true });
  await rm(dest, { recursive: true, force: true });
  await db.close();
});

describe("creaciones hechas en el navegador", () => {
  it("se guardan como trabajo terminado con WAV y MP3 y aparecen en el historial", async () => {
    const { jobId } = await saveCreation(db.db, admin, { name: "Jingle prueba", source: "jingle", lufs: -16 }, wavFile(2), mp3File(), root);
    const [job] = await db.db.select().from(aiJobs).where(eq(aiJobs.id, jobId));
    expect(job).toMatchObject({ kind: "creation", status: "succeeded", provider: "browser" });
    const assets = await db.db.select().from(aiAssets).where(eq(aiAssets.jobId, jobId));
    expect(assets.map((a) => a.format).sort()).toEqual(["mp3", "wav"]);
    expect(assets.find((a) => a.format === "wav")).toMatchObject({ sampleRate: 48000, channels: 2, bitDepth: 24, lufs: -16 });
    expect((await listJobs(db.db, admin, 30, "creation")).map((j) => j.id)).toContain(jobId);
    expect((await listJobs(db.db, admin, 30, "tts")).map((j) => j.id)).not.toContain(jobId);
    expect((await readdir(root)).length).toBeGreaterThanOrEqual(2);
  });

  it("valida el contenido real y no deja archivos huérfanos", async () => {
    const before = (await readdir(root)).length;
    await expect(saveCreation(db.db, admin, { name: "Mal", source: "editor" }, new File([new Uint8Array(100)], "a.wav"), mp3File(), root)).rejects.toThrow(/WAV/);
    await expect(saveCreation(db.db, admin, { name: "Mal", source: "editor" }, wavFile(), new File([new Uint8Array(100)], "a.mp3"), root)).rejects.toThrow(/MP3/);
    await expect(saveCreation(db.db, admin, { name: "Corto", source: "editor" }, wavFile(0.1), mp3File(), root)).rejects.toThrow(/0,3/);
    await expect(saveCreation(db.db, admin, { name: "x", source: "editor" }, wavFile(), mp3File(), root)).rejects.toThrow();
    expect((await readdir(root)).length).toBe(before);
  });

  it("solo administradores; un editor no puede guardar", async () => {
    await expect(saveCreation(db.db, editor, { name: "Nope nope", source: "editor" }, wavFile(), mp3File(), root)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveCreation(db.db, null, { name: "Nope nope", source: "editor" }, wavFile(), mp3File(), root)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("se aprueban y exportan igual que lo que genera el nodo", async () => {
    const { jobId } = await saveCreation(db.db, admin, { name: "Cuña lista", source: "jingle" }, wavFile(1), mp3File(), root);
    const mp3 = (await db.db.select().from(aiAssets).where(eq(aiAssets.jobId, jobId))).find((a) => a.format === "mp3")!;
    const settings: ExportSettings = { driver: "folder", dir: dest, sasUrl: "", prefix: "ai-studio", formats: ["mp3"] };
    const out = await approveAsset(db.db, admin, mp3.id, { category: "jingle" }, root, settings);
    expect(JSON.stringify(out)).toMatch(/done|exported|jingles/i);
    expect((await readdir(path.join(dest, "ai-studio"), { recursive: true })).some((f) => String(f).endsWith(".mp3"))).toBe(true);
  });

  it("se borran con sus archivos; no se pueden borrar trabajos del nodo por aquí", async () => {
    const { jobId } = await saveCreation(db.db, admin, { name: "Para borrar", source: "editor" }, wavFile(), mp3File(), root);
    const before = (await readdir(root)).length;
    await deleteCreation(db.db, admin, jobId, root);
    expect((await readdir(root)).length).toBe(before - 2);
    expect(await db.db.select().from(aiAssets).where(eq(aiAssets.jobId, jobId))).toHaveLength(0);
    await expect(deleteCreation(db.db, admin, jobId, root)).rejects.toThrow(/no existe/);
    await expect(deleteCreation(db.db, editor, jobId, root)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("perfiles de marca", () => {
  it("crear, listar, editar y borrar con validación y nombre único", async () => {
    const voice = (await listVoices(db.db, admin))[0]!;
    const b = await createBrand(db.db, admin, { name: "StereoFace Radio", slogan: "Siente la frecuencia", voiceId: voice.id, stylePrompt: "voz cálida", targetLufs: -15 });
    expect(b).toMatchObject({ name: "StereoFace Radio", targetLufs: -15, speed: 1, language: "es-CO" });
    await expect(createBrand(db.db, admin, { name: "StereoFace Radio" })).rejects.toThrow(/Ya hay una marca/);
    await expect(createBrand(db.db, admin, { name: "A" })).rejects.toThrow();
    await expect(createBrand(db.db, admin, { name: "Otra", targetLufs: 3 })).rejects.toThrow();
    await expect(createBrand(db.db, admin, { name: "Otra", voiceId: "00000000-0000-4000-8000-000000000000" })).rejects.toThrow(/voz/);
    const up = await updateBrand(db.db, admin, b.id, { name: "StereoFace", slogan: "Nuevo", targetLufs: -14 });
    expect(up).toMatchObject({ name: "StereoFace", slogan: "Nuevo", targetLufs: -14, voiceId: null });
    expect((await listBrands(db.db, admin)).map((x) => x.name)).toContain("StereoFace");
    await expect(createBrand(db.db, editor, { name: "Intruso" })).rejects.toBeInstanceOf(ForbiddenError);
    await deleteBrand(db.db, admin, b.id);
    await expect(deleteBrand(db.db, admin, b.id)).rejects.toThrow(/no existe/);
  });

  it("si se borra la voz, la marca se conserva sin voz", async () => {
    const [v] = await db.db.insert((await import("@/db/schema")).aiVoices).values({ name: "Temp", source: "reference", provider: "chatterbox" }).returning();
    const b = await createBrand(db.db, admin, { name: "Con voz temporal", voiceId: v!.id });
    await db.db.delete((await import("@/db/schema")).aiVoices).where(eq((await import("@/db/schema")).aiVoices.id, v!.id));
    expect((await listBrands(db.db, admin)).find((x) => x.id === b.id)?.voiceId).toBeNull();
  });
});
