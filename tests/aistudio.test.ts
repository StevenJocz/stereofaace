import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { ZodError } from "zod";
import type { DbHandle } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { ForbiddenError, can, type Actor } from "@/lib/rbac";
import { ROLES } from "@/modules/users/schema";
import { aiAssets, aiJobs, aiNodes, aiVoices, users } from "@/db/schema";
import { deleteAsset, parseRange, readAssetForAdmin, readReferenceForNode, storeNodeAsset } from "@/modules/aistudio/assets";
import { MAX_TEXT_CHARS } from "@/modules/aistudio/contracts";
import * as h from "@/modules/aistudio/handlers";
import { backoffMs, cancelJob, claimJob, completeJob, createTtsJob, failJob, getJob, recoverStaleJobs, renewLease, reportProgress } from "@/modules/aistudio/jobs";
import { authenticateNode, createNode, getStudioStatus, isOnline, recordHeartbeat, revokeNode } from "@/modules/aistudio/nodes";
import { createReferenceVoice, deleteReferenceVoice, listVoices } from "@/modules/aistudio/voices";
import { looksLikeMp3, parseWav } from "@/modules/aistudio/wav";
import { ttsParamsSchema } from "@/modules/aistudio/contracts";
import contractFixture from "../ai-studio/contract/claimed-job.json";
import { makeDb } from "./helpers";

let db: DbHandle;
let root: string;
let admin: Actor;
let editor: Actor;
let kokoroVoice: string;

/** WAV PCM 16 bits mono de prueba. */
function wav(seconds = 1, rate = 24000): Uint8Array {
  const samples = Math.floor(seconds * rate);
  const buf = new ArrayBuffer(44 + samples * 2);
  const v = new DataView(buf);
  const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF");
  v.setUint32(4, 36 + samples * 2, true);
  w(8, "WAVE");
  w(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  w(36, "data");
  v.setUint32(40, samples * 2, true);
  for (let i = 0; i < samples; i++) v.setInt16(44 + i * 2, Math.round(Math.sin(i / 20) * 8000), true);
  return new Uint8Array(buf);
}

const status = (over: Record<string, unknown> = {}) => ({
  version: "0.1.0",
  gpu: { name: "RTX 5060 Ti", vramTotalMb: 8192, vramFreeMb: 7000 },
  loadedProvider: null,
  activeJobId: null,
  providers: [
    { id: "kokoro", kind: "tts", available: true },
    { id: "chatterbox", kind: "tts", available: false, reason: "Sin pesos descargados" },
    { id: "mock", kind: "tts", available: true },
  ],
  ...over,
});

const mkUser = async (role: Actor["role"], n: string): Promise<Actor> => {
  const [u] = await db.db.insert(users).values({ email: `${n}@example.com`, name: n, role }).returning();
  return { id: u!.id, role: u!.role };
};

const text = "Siente la frecuencia. Vive la música. ¡Esto es StereoFace Radio!";
const ttsInput = (over: Record<string, unknown> = {}) => ({ text, voiceId: kokoroVoice, language: "es-CO", ...over });

async function newNode(name = "pc-gpu"): Promise<{ id: string; token: string }> {
  const { node, token } = await createNode(db.db, admin, { name });
  return { id: node.id, token };
}

beforeAll(async () => {
  process.env.AI_STUDIO_ENABLED = "1";
  db = await makeDb();
  root = await mkdtemp(path.join(tmpdir(), "sf-aistudio-"));
  admin = await mkUser("admin", "adm");
  editor = await mkUser("editor", "ed");
  const voices = await listVoices(db.db, admin);
  kokoroVoice = voices.find((v) => v.provider === "kokoro" && v.gender === "male")!.id;
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
  await db.close();
});

beforeEach(async () => {
  await db.db.delete(aiJobs); // cascada a los audios de los trabajos
});

describe("permisos: solo administrador", () => {
  it("únicamente admin y superadmin tienen permisos aistudio", () => {
    for (const role of ROLES) {
      const allowed = role === "admin" || role === "superadmin";
      for (const action of ["read", "create", "update", "delete", "manage"] as const) {
        expect(can(role, `aistudio:${action}`), `${role} aistudio:${action}`).toBe(allowed);
      }
    }
  });

  it("los servicios rechazan en el servidor a quien no es administrador", async () => {
    await expect(createTtsJob(db.db, editor, ttsInput())).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createTtsJob(db.db, null, ttsInput())).rejects.toBeInstanceOf(ForbiddenError);
    await expect(listVoices(db.db, editor)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createNode(db.db, editor, { name: "x-nodo" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(getStudioStatus(db.db, editor)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("con el módulo apagado nada funciona y los nodos no autentican", async () => {
    const node = await newNode("antes-de-apagar");
    process.env.AI_STUDIO_ENABLED = "0";
    try {
      await expect(createTtsJob(db.db, admin, ttsInput())).rejects.toMatchObject({ code: "ai_disabled" });
      expect(await authenticateNode(db.db, `Bearer ${node.token}`)).toBeNull();
      const res = await h.statusHandler(db.db, admin, new Request("http://localhost/api/ai-studio/status"));
      expect(res.status).toBe(404);
    } finally {
      process.env.AI_STUDIO_ENABLED = "1";
    }
  });
});

describe("nodos", () => {
  it("el token se muestra una vez y en la base solo queda su hash", async () => {
    const { id, token } = await newNode("hash");
    expect(token.startsWith("sfn_")).toBe(true);
    const [row] = await db.db.select().from(aiNodes).where(eq(aiNodes.id, id));
    expect(row!.tokenHash).not.toContain(token);
    expect(row!.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(await authenticateNode(db.db, `Bearer ${token}`)).toMatchObject({ id });
  });

  it("rechaza tokens ausentes, mal formados, ajenos o revocados", async () => {
    const { id, token } = await newNode("revocable");
    expect(await authenticateNode(db.db, null)).toBeNull();
    expect(await authenticateNode(db.db, token)).toBeNull(); // sin "Bearer"
    expect(await authenticateNode(db.db, "Bearer sfn_" + "a".repeat(43))).toBeNull();
    expect(await authenticateNode(db.db, "Bearer ' or 1=1 --")).toBeNull();
    await revokeNode(db.db, admin, id);
    expect(await authenticateNode(db.db, `Bearer ${token}`)).toBeNull();
  });

  it("se considera desconectado pasado un minuto sin señal y la interfaz lo refleja", async () => {
    const { id } = await newNode("latido");
    const t0 = new Date("2026-12-09T12:00:00Z");
    await recordHeartbeat(db.db, id, status(), t0);
    const [row] = await db.db.select().from(aiNodes).where(eq(aiNodes.id, id));
    expect(isOnline(row!.lastSeenAt, new Date(t0.getTime() + 30_000))).toBe(true);
    expect(isOnline(row!.lastSeenAt, new Date(t0.getTime() + 61_000))).toBe(false);
    expect(isOnline(null)).toBe(false);
  });

  it("el estado agrega proveedores solo según un nodo en línea", async () => {
    await db.db.delete(aiNodes);
    const before = await getStudioStatus(db.db, admin);
    expect(before.nodeOnline).toBe(false);
    expect(before.providers.every((p) => !p.available && p.reason === "Nodo desconectado")).toBe(true);
    const { id } = await newNode("en-linea");
    await recordHeartbeat(db.db, id, status());
    const after = await getStudioStatus(db.db, admin);
    expect(after.nodeOnline).toBe(true);
    expect(after.providers.find((p) => p.id === "kokoro")?.available).toBe(true);
    expect(after.providers.find((p) => p.id === "chatterbox")).toMatchObject({ available: false, reason: "Sin pesos descargados" });
  });

  it("la telemetría se valida", async () => {
    const { id } = await newNode("telemetria");
    await expect(recordHeartbeat(db.db, id, status({ gpu: { name: "x", vramTotalMb: -1, vramFreeMb: 0 } }))).rejects.toBeInstanceOf(ZodError);
  });
});

describe("crear trabajos", () => {
  it("valida el texto, la voz y los límites", async () => {
    await expect(createTtsJob(db.db, admin, ttsInput({ text: "   " }))).rejects.toBeInstanceOf(ZodError);
    await expect(createTtsJob(db.db, admin, ttsInput({ text: "a".repeat(MAX_TEXT_CHARS + 1) }))).rejects.toBeInstanceOf(ZodError);
    await expect(createTtsJob(db.db, admin, ttsInput({ text: "hola\u0000mundo" }))).rejects.toBeInstanceOf(ZodError);
    await expect(createTtsJob(db.db, admin, ttsInput({ speed: 5 }))).rejects.toBeInstanceOf(ZodError);
    await expect(createTtsJob(db.db, admin, ttsInput({ variations: 9 }))).rejects.toBeInstanceOf(ZodError);
    await expect(createTtsJob(db.db, admin, ttsInput({ voiceId: "no-es-uuid" }))).rejects.toBeInstanceOf(ZodError);
    await expect(createTtsJob(db.db, admin, ttsInput({ voiceId: "00000000-0000-4000-8000-000000000000" }))).rejects.toMatchObject({ code: "voice_not_found" });
  });

  it("crea el trabajo en cola con el proveedor de la voz y valores por defecto", async () => {
    const job = await createTtsJob(db.db, admin, ttsInput());
    expect(job).toMatchObject({ status: "queued", provider: "kokoro", progress: 0, attempts: 0 });
    expect(job.params).toMatchObject({ speed: 1, variations: 1, targetLufs: -16, language: "es-CO" });
  });

  it("la cola tiene tope", async () => {
    vi.resetModules();
    process.env.AI_STUDIO_MAX_ACTIVE_JOBS = "2";
    try {
      const jobs = await import("@/modules/aistudio/jobs");
      await jobs.createTtsJob(db.db, admin, ttsInput());
      await jobs.createTtsJob(db.db, admin, ttsInput());
      await expect(jobs.createTtsJob(db.db, admin, ttsInput())).rejects.toMatchObject({ code: "queue_full" });
    } finally {
      delete process.env.AI_STUDIO_MAX_ACTIVE_JOBS;
      vi.resetModules();
    }
  });
});

describe("cola: reclamar, progreso, cancelar, fallar, recuperar", () => {
  it("sin nodo los trabajos permanecen pendientes", async () => {
    const job = await createTtsJob(db.db, admin, ttsInput());
    const { id } = await newNode("ocioso");
    expect(await claimJob(db.db, id, { providers: ["chatterbox"] })).toBeNull(); // no ofrece el proveedor
    expect((await getJob(db.db, admin, job.id)).status).toBe("queued");
  });

  it("reclama con arrendamiento y entrega la voz y los parámetros", async () => {
    const job = await createTtsJob(db.db, admin, ttsInput({ speed: 0.9, variations: 2 }));
    const { id } = await newNode("reclama");
    const claimed = await claimJob(db.db, id, { providers: ["kokoro"] });
    expect(claimed).toMatchObject({ id: job.id, kind: "tts", provider: "kokoro", attempt: 1, leaseSeconds: 90 });
    expect(claimed!.params).toMatchObject({ speed: 0.9, variations: 2, text });
    expect(claimed!.voice).toMatchObject({ provider: "kokoro", providerVoice: expect.stringMatching(/^em_/), referenceAssetId: null });
    const after = await getJob(db.db, admin, job.id);
    expect(after).toMatchObject({ status: "running", attempts: 1 });
  });

  it("dos nodos nunca reciben el mismo trabajo", async () => {
    await createTtsJob(db.db, admin, ttsInput());
    const a = await newNode("nodo-a");
    const b = await newNode("nodo-b");
    const [x, y] = await Promise.all([claimJob(db.db, a.id, { providers: ["kokoro"] }), claimJob(db.db, b.id, { providers: ["kokoro"] })]);
    expect([x, y].filter(Boolean)).toHaveLength(1);
  });

  it("prefiere el proveedor ya cargado para no cambiar de modelo sin necesidad", async () => {
    const [mockVoice] = (await listVoices(db.db, admin)).filter((v) => v.provider === "mock");
    const first = await createTtsJob(db.db, admin, ttsInput({ voiceId: mockVoice!.id }));
    const second = await createTtsJob(db.db, admin, ttsInput());
    const { id } = await newNode("carga");
    const claimed = await claimJob(db.db, id, { providers: ["kokoro", "mock"], loadedProvider: "kokoro" });
    expect(claimed!.id).toBe(second.id);
    expect(first.id).not.toBe(claimed!.id);
  });

  it("el progreso renueva el arrendamiento y solo lo informa el nodo dueño", async () => {
    const job = await createTtsJob(db.db, admin, ttsInput());
    const a = await newNode("dueño");
    const b = await newNode("intruso");
    await claimJob(db.db, a.id, { providers: ["kokoro"] });
    expect(await reportProgress(db.db, a.id, job.id, { progress: 40, message: "Sintetizando" })).toEqual({ cancel: false });
    expect(await getJob(db.db, admin, job.id)).toMatchObject({ progress: 40, progressMessage: "Sintetizando" });
    await expect(reportProgress(db.db, b.id, job.id, { progress: 90, message: "" })).rejects.toMatchObject({ code: "job_not_yours" });
    await expect(reportProgress(db.db, a.id, job.id, { progress: 101, message: "" })).rejects.toBeInstanceOf(ZodError);
  });

  it("cancelar un trabajo en cola es inmediato", async () => {
    const job = await createTtsJob(db.db, admin, ttsInput());
    expect(await cancelJob(db.db, admin, job.id)).toMatchObject({ status: "cancelled" });
    const { id } = await newNode("tras-cancelar");
    expect(await claimJob(db.db, id, { providers: ["kokoro"] })).toBeNull();
    await expect(cancelJob(db.db, admin, job.id)).rejects.toMatchObject({ code: "job_finished" });
    await expect(cancelJob(db.db, editor, job.id)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("cancelar uno en ejecución avisa al nodo, que lo detiene", async () => {
    const job = await createTtsJob(db.db, admin, ttsInput());
    const { id } = await newNode("cancelable");
    await claimJob(db.db, id, { providers: ["kokoro"] });
    expect(await cancelJob(db.db, admin, job.id)).toMatchObject({ status: "running", cancelRequested: true });
    expect(await reportProgress(db.db, id, job.id, { progress: 10, message: "" })).toEqual({ cancel: true });
    expect(await renewLease(db.db, id, job.id)).toEqual([job.id]);
    await expect(storeNodeAsset(db.db, id, job.id, { variant: 0, format: "wav" }, wav(), root)).rejects.toMatchObject({ code: "job_cancelled" });
    await failJob(db.db, id, job.id, { error: "cancelado", cancelled: true });
    expect(await getJob(db.db, admin, job.id)).toMatchObject({ status: "cancelled" });
  });

  it("un fallo transitorio reintenta con espera creciente y al agotar los intentos falla", async () => {
    const job = await createTtsJob(db.db, admin, ttsInput());
    const { id } = await newNode("reintentos");
    const t0 = new Date(); // el trabajo nace con la hora real de la base: el reloj de la prueba parte de ahora
    expect(backoffMs(1)).toBe(15_000);
    expect(backoffMs(2)).toBe(30_000);

    await claimJob(db.db, id, { providers: ["kokoro"] }, t0);
    expect(await failJob(db.db, id, job.id, { error: "CUDA out of memory", retryable: true }, t0)).toEqual({ willRetry: true });
    expect(await getJob(db.db, admin, job.id)).toMatchObject({ status: "queued", error: "CUDA out of memory" });
    expect(await claimJob(db.db, id, { providers: ["kokoro"] }, new Date(t0.getTime() + 5_000))).toBeNull(); // aún en espera
    expect((await claimJob(db.db, id, { providers: ["kokoro"] }, new Date(t0.getTime() + 16_000)))?.attempt).toBe(2);

    await failJob(db.db, id, job.id, { error: "otra vez", retryable: true }, t0);
    expect((await claimJob(db.db, id, { providers: ["kokoro"] }, new Date(t0.getTime() + 60_000)))?.attempt).toBe(3);
    expect(await failJob(db.db, id, job.id, { error: "definitivo", retryable: true }, t0)).toEqual({ willRetry: false });
    expect(await getJob(db.db, admin, job.id)).toMatchObject({ status: "failed", error: "definitivo" });
  });

  it("un fallo no reintentable cierra el trabajo de inmediato", async () => {
    const job = await createTtsJob(db.db, admin, ttsInput());
    const { id } = await newNode("sin-reintento");
    await claimJob(db.db, id, { providers: ["kokoro"] });
    await failJob(db.db, id, job.id, { error: "El modelo no está instalado", retryable: false });
    expect(await getJob(db.db, admin, job.id)).toMatchObject({ status: "failed" });
  });

  it("si el nodo desaparece, el trabajo vuelve a la cola; sin intentos, falla; cancelado, se cancela", async () => {
    const { id } = await newNode("se-cae");
    const lost = await createTtsJob(db.db, admin, ttsInput());
    const t0 = new Date();
    const later = new Date(t0.getTime() + 10 * 60_000);
    await claimJob(db.db, id, { providers: ["kokoro"] }, t0);
    expect(await recoverStaleJobs(db.db, new Date(t0.getTime() + 30_000))).toBe(0); // arrendamiento vigente
    expect(await recoverStaleJobs(db.db, later)).toBe(1);
    expect(await getJob(db.db, admin, lost.id)).toMatchObject({ status: "queued" });

    await db.db.update(aiJobs).set({ status: "running", nodeId: id, attempts: 3, leaseExpiresAt: t0 }).where(eq(aiJobs.id, lost.id));
    await recoverStaleJobs(db.db, later);
    expect(await getJob(db.db, admin, lost.id)).toMatchObject({ status: "failed" });

    await db.db.update(aiJobs).set({ status: "running", nodeId: id, attempts: 1, cancelRequested: true, leaseExpiresAt: t0, error: null }).where(eq(aiJobs.id, lost.id));
    await recoverStaleJobs(db.db, later);
    expect(await getJob(db.db, admin, lost.id)).toMatchObject({ status: "cancelled" });
  });
});

describe("audios generados", () => {
  async function runningJob(variations = 1) {
    const job = await createTtsJob(db.db, admin, ttsInput({ variations }));
    const node = await newNode(`audio-${job.id.slice(0, 4)}`);
    await claimJob(db.db, node.id, { providers: ["kokoro"] });
    return { job, node };
  }

  it("lee la cabecera WAV y rechaza lo que no lo es", () => {
    expect(parseWav(wav(2, 24000))).toMatchObject({ sampleRate: 24000, channels: 1, bitDepth: 16, format: "pcm" });
    expect(parseWav(wav(2, 24000))!.durationSec).toBeCloseTo(2, 3);
    expect(parseWav(new Uint8Array(100))).toBeNull();
    expect(parseWav(new TextEncoder().encode("RIFF....WAVEfmt "))).toBeNull();
    expect(looksLikeMp3(new Uint8Array([0x49, 0x44, 0x33, 4, 0]))).toBe(true);
    expect(looksLikeMp3(new Uint8Array([1, 2, 3, 4]))).toBe(false);
  });

  it("guarda el audio del nodo, mide la duración en el servidor y completa el trabajo", async () => {
    const { job, node } = await runningJob();
    const stored = await storeNodeAsset(db.db, node.id, job.id, { variant: 0, format: "wav", seed: "42", lufs: "-16.1", truePeakDb: "-1.2" }, wav(2), root);
    await storeNodeAsset(db.db, node.id, job.id, { variant: 0, format: "mp3", durationSec: "2" }, new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0]), root);
    await completeJob(db.db, node.id, job.id, { metrics: { rtf: 0.4, vramPeakMb: 3100 } });
    const done = await getJob(db.db, admin, job.id);
    expect(done).toMatchObject({ status: "succeeded", progress: 100, metrics: { rtf: 0.4, vramPeakMb: 3100 } });
    expect(done.assets).toHaveLength(2);
    expect(done.assets.find((a) => a.format === "wav")).toMatchObject({ sampleRate: 24000, channels: 1, bitDepth: 16, seed: 42, lufs: -16.1, truePeakDb: -1.2 });
    const file = await readAssetForAdmin(db.db, admin, stored.id, root);
    expect(file.mime).toBe("audio/wav");
    expect(file.bytes.length).toBeGreaterThan(40000);
    await expect(readAssetForAdmin(db.db, editor, stored.id, root)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("un reintento reemplaza la variante en vez de duplicarla", async () => {
    const { job, node } = await runningJob();
    await storeNodeAsset(db.db, node.id, job.id, { variant: 0, format: "wav" }, wav(1), root);
    await storeNodeAsset(db.db, node.id, job.id, { variant: 0, format: "wav" }, wav(2), root);
    const wavs = (await getJob(db.db, admin, job.id)).assets.filter((a) => a.format === "wav");
    expect(wavs).toHaveLength(1);
    expect(wavs[0]!.durationSec).toBeCloseTo(2, 2);
  });

  it("rechaza audio inválido, variantes fuera de rango y nodos ajenos", async () => {
    const { job, node } = await runningJob();
    const other = await newNode("ajeno");
    await expect(storeNodeAsset(db.db, node.id, job.id, { variant: 0, format: "wav" }, new Uint8Array(500), root)).rejects.toMatchObject({ code: "asset_bad_audio" });
    await expect(storeNodeAsset(db.db, node.id, job.id, { variant: 0, format: "mp3" }, wav(), root)).rejects.toMatchObject({ code: "asset_bad_audio" });
    await expect(storeNodeAsset(db.db, node.id, job.id, { variant: 7, format: "wav" }, wav(), root)).rejects.toBeInstanceOf(ZodError);
    await expect(storeNodeAsset(db.db, other.id, job.id, { variant: 0, format: "wav" }, wav(), root)).rejects.toMatchObject({ code: "job_not_yours" });
  });

  it("no se puede completar un trabajo sin audio", async () => {
    const { job, node } = await runningJob();
    await expect(completeJob(db.db, node.id, job.id, {})).rejects.toMatchObject({ code: "job_no_output" });
  });

  it("eliminar un audio borra la fila y el archivo", async () => {
    const { job, node } = await runningJob();
    const a = await storeNodeAsset(db.db, node.id, job.id, { variant: 0, format: "wav" }, wav(), root);
    const before = (await readdir(root)).length;
    await expect(deleteAsset(db.db, editor, a.id, root)).rejects.toBeInstanceOf(ForbiddenError);
    await deleteAsset(db.db, admin, a.id, root);
    expect((await readdir(root)).length).toBe(before - 1);
    await expect(readAssetForAdmin(db.db, admin, a.id, root)).rejects.toMatchObject({ code: "asset_not_found" });
  });

  it("interpreta rangos HTTP", () => {
    expect(parseRange("bytes=0-99", 1000)).toEqual({ start: 0, end: 99 });
    expect(parseRange("bytes=900-", 1000)).toEqual({ start: 900, end: 999 });
    expect(parseRange("bytes=-100", 1000)).toEqual({ start: 900, end: 999 });
    expect(parseRange("bytes=0-9999", 1000)).toEqual({ start: 0, end: 999 });
    expect(parseRange("bytes=2000-3000", 1000)).toBeNull();
    expect(parseRange("bytes=5-1", 1000)).toBeNull();
    expect(parseRange("garbage", 1000)).toBeNull();
    expect(parseRange(null, 1000)).toBeNull();
  });
});

describe("voces de referencia y consentimiento", () => {
  const meta = (over: Record<string, unknown> = {}) => ({
    name: "Locutor demo",
    gender: "male",
    language: "es-CO",
    accent: "Bogotano",
    description: "",
    consentHolder: "Juan Pérez",
    consentStatement: "Autorización escrita firmada el 1 de diciembre de 2026 para uso en StereoFace Radio.",
    consentConfirmed: true,
    ...over,
  });
  const sample = () => new File([wav(6, 24000) as BlobPart], "muestra.wav", { type: "audio/wav" });

  it("exige consentimiento confirmado y descrito", async () => {
    await expect(createReferenceVoice(db.db, admin, meta({ consentConfirmed: false }), sample(), root)).rejects.toBeInstanceOf(ZodError);
    await expect(createReferenceVoice(db.db, admin, meta({ consentStatement: "sí" }), sample(), root)).rejects.toBeInstanceOf(ZodError);
    await expect(createReferenceVoice(db.db, admin, meta({ consentHolder: "" }), sample(), root)).rejects.toBeInstanceOf(ZodError);
    await expect(createReferenceVoice(db.db, editor, meta(), sample(), root)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("rechaza archivos que no son audio", async () => {
    const fake = new File([new TextEncoder().encode("esto no es audio, solo texto") as BlobPart], "x.wav", { type: "audio/wav" });
    await expect(createReferenceVoice(db.db, admin, meta(), fake, root)).rejects.toMatchObject({ code: "reference_bad_audio" });
  });

  it("registra el consentimiento, solo la descarga el nodo con un trabajo suyo y se elimina para siempre", async () => {
    const voice = await createReferenceVoice(db.db, admin, meta(), sample(), root);
    expect(voice).toMatchObject({ source: "reference", provider: "chatterbox", hasConsent: true, consentHolder: "Juan Pérez" });
    const [row] = await db.db.select().from(aiVoices).where(eq(aiVoices.id, voice.id));
    expect(row!.consentBy).toBe(admin.id);
    expect(row!.consentAt).toBeInstanceOf(Date);

    const node = await newNode("clona");
    await expect(readReferenceForNode(db.db, node.id, row!.referenceAssetId!, root)).rejects.toMatchObject({ code: "asset_forbidden" });

    const job = await createTtsJob(db.db, admin, ttsInput({ voiceId: voice.id }));
    const claimed = await claimJob(db.db, node.id, { providers: ["chatterbox"] });
    expect(claimed!.id).toBe(job.id);
    expect(claimed!.voice.referenceAssetId).toBe(row!.referenceAssetId);
    expect(claimed!.voice.referenceSha256).toMatch(/^[0-9a-f]{64}$/);
    const ref = await readReferenceForNode(db.db, node.id, row!.referenceAssetId!, root);
    expect(ref.bytes.length).toBeGreaterThan(1000);

    // La muestra no se sirve a través de la ruta de audios del administrador.
    await expect(readAssetForAdmin(db.db, admin, row!.referenceAssetId!, root)).rejects.toMatchObject({ code: "asset_not_found" });

    const files = (await readdir(root)).length;
    await deleteReferenceVoice(db.db, admin, voice.id, root);
    expect((await readdir(root)).length).toBe(files - 1);
    expect(await db.db.select().from(aiVoices).where(eq(aiVoices.id, voice.id))).toHaveLength(0);
    expect(await db.db.select().from(aiAssets).where(eq(aiAssets.id, row!.referenceAssetId!))).toHaveLength(0);
  });

  it("las voces integradas no se pueden eliminar", async () => {
    await expect(deleteReferenceVoice(db.db, admin, kokoroVoice, root)).rejects.toMatchObject({ code: "voice_builtin" });
  });
});

describe("contrato compartido con el nodo", () => {
  it("el trabajo de ejemplo que también lee Python cumple el esquema Zod y la forma real de claimJob", async () => {
    const params = ttsParamsSchema.parse(contractFixture.params);
    expect(params.variations).toBe(2);
    const job = await createTtsJob(db.db, admin, ttsInput({ variations: 2 }));
    const { id } = await newNode("contrato");
    const claimed = (await claimJob(db.db, id, { providers: ["kokoro"] }))!;
    expect(claimed.id).toBe(job.id);
    expect(Object.keys(claimed).sort()).toEqual(Object.keys(contractFixture).sort());
    expect(Object.keys(claimed.voice).sort()).toEqual(Object.keys(contractFixture.voice).sort());
    expect(Object.keys(claimed.params).filter((k) => !["exaggeration", "cfgWeight", "temperature", "seed", "stylePrompt", "styleRefAssetId"].includes(k)).sort()).toEqual(
      Object.keys(contractFixture.params).sort(),
    );
  });
});

describe("rutas HTTP", () => {
  const origin = "http://localhost:3000";
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    new Request(origin + path, { method: "POST", headers: { origin, "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

  it("sin sesión 401; sin permiso 403; origen ajeno 403", async () => {
    expect((await h.jobsListHandler(db.db, null, new Request(origin + "/api/ai-studio/jobs"))).status).toBe(401);
    expect((await h.jobsListHandler(db.db, editor, new Request(origin + "/api/ai-studio/jobs"))).status).toBe(403);
    expect((await h.jobCreateHandler(db.db, editor, post("/api/ai-studio/jobs", ttsInput()))).status).toBe(403);
    const foreign = post("/api/ai-studio/jobs", ttsInput(), { origin: "https://evil.example" });
    expect((await h.jobCreateHandler(db.db, admin, foreign)).status).toBe(403);
    expect((await h.jobCreateHandler(db.db, admin, new Request(origin + "/api/ai-studio/jobs", { method: "POST", body: "{}" }))).status).toBe(403); // sin Origin
  });

  it("crea un trabajo y responde 400 con el mensaje de validación", async () => {
    const ok = await h.jobCreateHandler(db.db, admin, post("/api/ai-studio/jobs", ttsInput()));
    expect(ok.status).toBe(201);
    const bad = await h.jobCreateHandler(db.db, admin, post("/api/ai-studio/jobs", ttsInput({ text: "" })));
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toContain("Escribe el texto");
    const garbage = await h.jobCreateHandler(db.db, admin, new Request(origin + "/api/ai-studio/jobs", { method: "POST", headers: { origin, "content-length": "5" }, body: "{nop}" }));
    expect(garbage.status).toBe(400);
  });

  it("las rutas del nodo exigen token", async () => {
    const noToken = new Request(origin + "/api/ai-studio/node/claim", { method: "POST", headers: { "content-length": "2" }, body: "{}" });
    expect((await h.nodeClaimHandler(db.db, noToken)).status).toBe(401);
    const bad = new Request(origin + "/api/ai-studio/node/claim", { method: "POST", headers: { authorization: "Bearer sfn_" + "x".repeat(43) }, body: "{}" });
    expect((await h.nodeClaimHandler(db.db, bad)).status).toBe(401);
  });

  it("ciclo completo por HTTP: latido, reclamo, subida, finalización y descarga con Range", async () => {
    const { token } = await newNode("http");
    const auth = { authorization: `Bearer ${token}` };
    const job = await createTtsJob(db.db, admin, ttsInput());

    const hb = await h.nodeHeartbeatHandler(db.db, new Request(origin + "/x", { method: "POST", headers: auth, body: JSON.stringify(status()) }));
    expect(hb.status).toBe(200);

    const none = await h.nodeClaimHandler(db.db, new Request(origin + "/x", { method: "POST", headers: auth, body: JSON.stringify({ providers: ["chatterbox"] }) }));
    expect(none.status).toBe(204);
    const claim = await h.nodeClaimHandler(db.db, new Request(origin + "/x", { method: "POST", headers: auth, body: JSON.stringify({ providers: ["kokoro"] }) }));
    expect(claim.status).toBe(200);
    expect((await claim.json()).job.id).toBe(job.id);

    const bytes = wav(1.5);
    const put = await h.nodeAssetPutHandler(
      db.db,
      new Request(`${origin}/x?variant=0&format=wav&seed=7`, { method: "PUT", headers: { ...auth, "content-length": String(bytes.length) }, body: bytes as BodyInit }),
      job.id,
      root,
    );
    expect(put.status).toBe(201);
    const assetId = (await put.json()).id as string;
    const tooBig = await h.nodeAssetPutHandler(db.db, new Request(`${origin}/x?variant=0&format=wav`, { method: "PUT", headers: { ...auth, "content-length": String(500 * 1024 * 1024) }, body: "x" }), job.id, root);
    expect(tooBig.status).toBe(413);

    const done = await h.nodeCompleteHandler(db.db, new Request(origin + "/x", { method: "POST", headers: auth, body: JSON.stringify({ metrics: { rtf: 0.3 } }) }), job.id);
    expect(done.status).toBe(200);

    const get = (range?: string, download = false) =>
      h.assetGetHandler(db.db, admin, new Request(`${origin}/api/ai-studio/assets/${assetId}${download ? "?download=1" : ""}`, { headers: range ? { range } : {} }), assetId, root);
    const full = await get();
    expect(full.status).toBe(200);
    expect(full.headers.get("content-type")).toBe("audio/wav");
    expect(full.headers.get("cache-control")).toContain("no-store");
    expect(full.headers.get("x-content-type-options")).toBe("nosniff");
    expect((await full.arrayBuffer()).byteLength).toBe(bytes.length);
    const part = await get("bytes=0-99");
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe(`bytes 0-99/${bytes.length}`);
    expect((await get(undefined, true)).headers.get("content-disposition")).toMatch(/^attachment; filename="stereoface-[0-9a-f]{8}\.wav"$/);
    expect((await h.assetGetHandler(db.db, editor, new Request(origin + "/x"), assetId, root)).status).toBe(403);
    expect((await h.assetGetHandler(db.db, admin, new Request(origin + "/x"), "../../etc/passwd", root)).status).toBe(400);
  });

  it("revocar un nodo corta su acceso en la siguiente petición", async () => {
    const { id, token } = await newNode("revocado-http");
    const req = () => new Request(origin + "/x", { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ providers: ["kokoro"] }) });
    expect((await h.nodeClaimHandler(db.db, req())).status).toBe(204);
    const res = await h.nodeRevokeHandler(db.db, admin, new Request(origin + "/x", { method: "DELETE", headers: { origin } }), id);
    expect(res.status).toBe(200);
    expect((await h.nodeClaimHandler(db.db, req())).status).toBe(401);
  });
});

// Evita avisos de importación sin uso en la tipificación estricta.
void DomainError;
