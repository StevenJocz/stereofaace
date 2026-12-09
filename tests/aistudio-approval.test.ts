import { createServer, type Server } from "node:http";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { DbHandle } from "@/lib/db";
import { ForbiddenError, type Actor } from "@/lib/rbac";
import { aiAssets, aiJobs, users } from "@/db/schema";
import { approveAsset } from "@/modules/aistudio/approval";
import { createStyleReference, deleteStyleReference, listStyleReferences, readAssetForAdmin, readReferenceForNode, storeNodeAsset } from "@/modules/aistudio/assets";
import { exportSettings, type ExportSettings } from "@/modules/aistudio/config";
import { exportConfigProblem, exportKey } from "@/modules/aistudio/export";
import { claimJob, completeJob, createTtsJob } from "@/modules/aistudio/jobs";
import { createNode, getStudioStatus } from "@/modules/aistudio/nodes";
import { suggestFromPrompt } from "@/modules/aistudio/style";
import { listVoices } from "@/modules/aistudio/voices";
import { AzuraClient } from "@/modules/studio/azuracast";
import { saveStudioConfig } from "@/modules/studio/settings";
import { makeDb } from "./helpers";

let db: DbHandle;
let root: string;
let dest: string;
let admin: Actor;
let editor: Actor;
let voiceId: string;

function wav(seconds = 1, rate = 24000): Uint8Array {
  const n = Math.floor(seconds * rate);
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); w(8, "WAVE"); w(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, "data"); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(Math.sin(i / 20) * 8000), true);
  return new Uint8Array(buf);
}
const mp3Bytes = () => new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0, ...new Array(2000).fill(1)]);
const mkUser = async (role: Actor["role"], n: string): Promise<Actor> => {
  const [u] = await db.db.insert(users).values({ email: `${n}@example.com`, name: n, role }).returning();
  return { id: u!.id, role: u!.role };
};
const text = "Siente la frecuencia. Vive la música. ¡Esto es StereoFace Radio!";
const folder = (): ExportSettings => ({ driver: "folder", dir: dest, sasUrl: "", prefix: "ai-studio", formats: ["wav", "mp3"] });

async function finishedJob(extra: Record<string, unknown> = {}) {
  const job = await createTtsJob(db.db, admin, { text, voiceId, ...extra });
  const node = (await createNode(db.db, admin, { name: `n-${job.id.slice(0, 4)}` })).node;
  const claimed = await claimJob(db.db, node.id, { providers: ["kokoro"] });
  await storeNodeAsset(db.db, node.id, job.id, { variant: 0, format: "wav" }, wav(2), root);
  await storeNodeAsset(db.db, node.id, job.id, { variant: 0, format: "mp3", durationSec: "2" }, mp3Bytes(), root);
  await completeJob(db.db, node.id, job.id, { metrics: {} });
  const assets = await db.db.select().from(aiAssets).where(eq(aiAssets.jobId, job.id));
  return { job, node, claimed, wavAsset: assets.find((a) => a.format === "wav")!, mp3Asset: assets.find((a) => a.format === "mp3")! };
}

beforeAll(async () => {
  process.env.AI_STUDIO_ENABLED = "1";
  db = await makeDb();
  root = await mkdtemp(path.join(tmpdir(), "sf-ai-root-"));
  dest = await mkdtemp(path.join(tmpdir(), "sf-ai-dest-"));
  admin = await mkUser("admin", "adm2");
  editor = await mkUser("editor", "ed2");
  voiceId = (await listVoices(db.db, admin)).find((v) => v.provider === "kokoro" && v.gender === "male")!.id;
});
afterAll(async () => {
  await rm(root, { recursive: true, force: true });
  await rm(dest, { recursive: true, force: true });
  await db.close();
});
beforeEach(async () => {
  await db.db.delete(aiJobs);
});

describe("prompt de estilo", () => {
  it("traduce lo que se puede traducir y avisa de lo que no", () => {
    const s = suggestFromPrompt("Voz de hombre grave, cálida, energética y rápida, con acento colombiano");
    expect(s).toMatchObject({ gender: "male", speed: 1.12, exaggeration: 0.8 });
    expect(s.notes.join(" ")).toMatch(/acento/);
    expect(s.notes.join(" ")).toMatch(/timbre/);
    expect(suggestFromPrompt("tranquila y suave").speed).toBe(0.9);
    expect(suggestFromPrompt("xyz").notes[0]).toMatch(/No reconocí/);
  });

  it("se guarda con el trabajo y se valida la longitud", async () => {
    const job = await createTtsJob(db.db, admin, { text, voiceId, stylePrompt: "  Voz profunda y cálida  " });
    expect(job.params).toMatchObject({ stylePrompt: "Voz profunda y cálida", matchLoudness: true, matchDuration: false });
    await expect(createTtsJob(db.db, admin, { text, voiceId, stylePrompt: "x".repeat(501) })).rejects.toThrow();
  });
});

describe("audio de referencia de estilo (jingle de ejemplo)", () => {
  const file = (bytes: Uint8Array = wav(4), name = "jingle.wav") => new File([bytes as BlobPart], name);
  const meta = { name: "Jingle de ejemplo", rightsConfirmed: true };

  it("exige confirmar el uso, valida el audio y solo lo pueden usar admins", async () => {
    await expect(createStyleReference(db.db, admin, { ...meta, rightsConfirmed: false }, file(), root)).rejects.toThrow();
    await expect(createStyleReference(db.db, admin, meta, new File(["no es audio"], "x.mp3"), root)).rejects.toMatchObject({ code: "reference_bad_audio" });
    await expect(createStyleReference(db.db, editor, meta, file(), root)).rejects.toBeInstanceOf(ForbiddenError);
    const ref = await createStyleReference(db.db, admin, meta, file(), root);
    expect(ref).toMatchObject({ name: "Jingle de ejemplo", format: "wav" });
    expect(await listStyleReferences(db.db, admin)).toHaveLength(1);
    await expect(readAssetForAdmin(db.db, admin, ref.id, root)).rejects.toMatchObject({ code: "asset_not_found" }); // privado
    await deleteStyleReference(db.db, admin, ref.id, root);
    expect(await listStyleReferences(db.db, admin)).toHaveLength(0);
  });

  it("el trabajo la lleva al nodo, que la descarga solo mientras la usa", async () => {
    const ref = await createStyleReference(db.db, admin, meta, file(), root);
    await expect(createTtsJob(db.db, admin, { text, voiceId, styleRefAssetId: crypto.randomUUID() })).rejects.toMatchObject({ code: "style_ref_not_found" });
    const job = await createTtsJob(db.db, admin, { text, voiceId, styleRefAssetId: ref.id, matchDuration: true });
    const node = (await createNode(db.db, admin, { name: "estilo-1" })).node;
    await expect(readReferenceForNode(db.db, node.id, ref.id, root)).rejects.toMatchObject({ code: "asset_forbidden" });
    const claimed = (await claimJob(db.db, node.id, { providers: ["kokoro"] }))!;
    expect(claimed.id).toBe(job.id);
    expect(claimed.styleRef).toMatchObject({ assetId: ref.id });
    expect(claimed.styleRef!.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect((await readReferenceForNode(db.db, node.id, ref.id, root)).bytes.length).toBeGreaterThan(1000);
    const other = (await createNode(db.db, admin, { name: "estilo-2" })).node;
    await expect(readReferenceForNode(db.db, other.id, ref.id, root)).rejects.toMatchObject({ code: "asset_forbidden" });
  });

  it("si la referencia se borra antes de empezar, el trabajo se genera sin ella", async () => {
    const ref = await createStyleReference(db.db, admin, meta, file(), root);
    await createTtsJob(db.db, admin, { text, voiceId, styleRefAssetId: ref.id });
    await deleteStyleReference(db.db, admin, ref.id, root);
    const node = (await createNode(db.db, admin, { name: "estilo-3" })).node;
    expect((await claimJob(db.db, node.id, { providers: ["kokoro"] }))!.styleRef).toBeNull();
  });
});

describe("aprobar y enviar al destino", () => {
  it("destino apagado por defecto: aprobar solo marca, no envía", async () => {
    expect(exportSettings({}).driver).toBe("off");
    const { wavAsset } = await finishedJob();
    const r = await approveAsset(db.db, admin, wavAsset.id, { category: "jingle" }, root, exportSettings({}));
    expect(r.files.map((f) => f.status)).toEqual(["skipped", "skipped"]);
    const [row] = await db.db.select().from(aiAssets).where(eq(aiAssets.id, wavAsset.id));
    expect(row).toMatchObject({ approved: true, category: "jingle", exportStatus: null });
  });

  it("solo un administrador aprueba", async () => {
    const { wavAsset } = await finishedJob();
    await expect(approveAsset(db.db, editor, wavAsset.id, { category: "jingle" }, root, folder())).rejects.toBeInstanceOf(ForbiddenError);
    await expect(approveAsset(db.db, admin, wavAsset.id, { category: "otra-cosa" }, root, folder())).rejects.toThrow();
  });

  it("al aprobar copia WAV y MP3 a <destino>/<prefijo>/<categoría>/<año>/<mes>/ y es idempotente", async () => {
    const { wavAsset, mp3Asset } = await finishedJob();
    const r = await approveAsset(db.db, admin, mp3Asset.id, { category: "comercial", name: "Spot Verano ¡2026!" }, root, folder());
    expect(r.files.map((f) => f.status)).toEqual(["done", "done"]);
    const paths = r.files.map((f) => f.path!);
    for (const p of paths) {
      expect(p.startsWith(path.join(dest, "ai-studio", "comerciales"))).toBe(true);
      expect(path.basename(p)).toMatch(/^\d{4}-\d{2}-\d{2}-spot-verano-2026-[0-9a-f]{8}\.(wav|mp3)$/);
      expect((await stat(p)).size).toBeGreaterThan(1000);
    }
    expect((await readFile(paths.find((p) => p.endsWith(".wav"))!)).subarray(0, 4).toString()).toBe("RIFF");
    const again = await approveAsset(db.db, admin, wavAsset.id, { category: "comercial", name: "Spot Verano ¡2026!" }, root, folder());
    expect(again.files.map((f) => f.path).sort()).toEqual([...paths].sort());
    const [row] = await db.db.select().from(aiAssets).where(eq(aiAssets.id, wavAsset.id));
    expect(row).toMatchObject({ approved: true, category: "comercial", exportStatus: "done", exportError: null });
    expect(row!.exportedAt).toBeInstanceOf(Date);
  });

  it("el nombre no puede salirse de la carpeta de destino", () => {
    const key = exportKey(folder(), "jingle", "../../etc/passwd", "1a2b3c4d-0000-0000-0000-000000000000", "wav", new Date("2026-12-09T10:00:00Z"));
    expect(key).toBe("ai-studio/jingles/2026/12/2026-12-09-etc-passwd-1a2b3c4d.wav");
  });

  it("un destino mal configurado deja el audio aprobado, marca el error y se reintenta", async () => {
    const { wavAsset } = await finishedJob();
    const bad: ExportSettings = { driver: "folder", dir: "relativa/no/vale", sasUrl: "", prefix: "", formats: ["wav", "mp3"] };
    expect(exportConfigProblem(bad)).toMatch(/absoluta/);
    const r = await approveAsset(db.db, admin, wavAsset.id, { category: "jingle" }, root, bad);
    expect(r.files.every((f) => f.status === "failed")).toBe(true);
    const [row] = await db.db.select().from(aiAssets).where(eq(aiAssets.id, wavAsset.id));
    expect(row).toMatchObject({ approved: true, exportStatus: "failed" });
    const retry = await approveAsset(db.db, admin, wavAsset.id, { category: "jingle" }, root, folder());
    expect(retry.files.every((f) => f.status === "done")).toBe(true);
  });

  describe("Azure Blob (servidor simulado)", () => {
    let server: Server;
    let base = "";
    let status = 201;
    const seen: { method: string; url: string; headers: Record<string, string | string[] | undefined>; bytes: number }[] = [];
    beforeAll(async () => {
      server = createServer((req, res) => {
        let n = 0;
        req.on("data", (c: Buffer) => (n += c.length));
        req.on("end", () => {
          seen.push({ method: req.method!, url: req.url!, headers: req.headers, bytes: n });
          res.statusCode = status;
          res.end();
        });
      });
      await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
      base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    });
    afterAll(() => new Promise<void>((r) => server.close(() => r())));
    const azure = (): ExportSettings => ({ driver: "azure-blob", dir: "", sasUrl: `${base}/radio?sv=2023&sig=SECRETO`, prefix: "ai-studio", formats: ["wav", "mp3"] });

    it("sube con PUT BlockBlob sin sobrescribir y no revela el SAS", async () => {
      seen.length = 0;
      status = 201;
      const { wavAsset } = await finishedJob();
      const r = await approveAsset(db.db, admin, wavAsset.id, { category: "jingle", name: "Mi Jingle" }, root, azure());
      expect(r.files.map((f) => f.status)).toEqual(["done", "done"]);
      expect(seen).toHaveLength(2);
      expect(seen[0]!.method).toBe("PUT");
      expect(seen[0]!.url).toMatch(/^\/radio\/ai-studio\/jingles\/\d{4}\/\d{2}\/[\w-]+\.(wav|mp3)\?sv=2023&sig=SECRETO$/);
      expect(seen[0]!.headers["x-ms-blob-type"]).toBe("BlockBlob");
      expect(seen[0]!.headers["if-none-match"]).toBe("*");
      expect(JSON.stringify(r)).not.toContain("SECRETO");
      const st = await getStudioStatus(db.db, admin);
      expect(st.export.driver).toBe("off"); // el entorno de la prueba no lo configura
    });

    it("un 403 (SAS vencido o sin permiso) queda como error legible y sin filtrar el SAS", async () => {
      status = 403;
      const { wavAsset } = await finishedJob();
      const r = await approveAsset(db.db, admin, wavAsset.id, { category: "otro" }, root, azure());
      expect(r.files.every((f) => f.status === "failed")).toBe(true);
      expect(r.files[0]!.error).toMatch(/403.*SAS/);
      expect(JSON.stringify(r)).not.toContain("SECRETO");
      status = 409; // ya existía: cuenta como enviado
      const retry = await approveAsset(db.db, admin, wavAsset.id, { category: "otro" }, root, azure());
      expect(retry.files.every((f) => f.status === "done")).toBe(true);
    });

    it("rechaza SAS sin contenedor, sin token o http remoto", () => {
      const s = (sasUrl: string): ExportSettings => ({ driver: "azure-blob", dir: "", sasUrl, prefix: "", formats: ["wav", "mp3"] });
      expect(exportConfigProblem(s("https://cuenta.blob.core.windows.net/?sig=x"))).toMatch(/contenedor/);
      expect(exportConfigProblem(s("https://cuenta.blob.core.windows.net/radio"))).toMatch(/SAS/);
      expect(exportConfigProblem(s("http://cuenta.blob.core.windows.net/radio?sig=x"))).toMatch(/https/);
      expect(exportConfigProblem(s("https://cuenta.blob.core.windows.net/radio?sig=x"))).toBeNull();
    });
  });
});

describe("destino AzuraCast (biblioteca de la radio)", () => {
  const az = (): ExportSettings => exportSettings({ AI_STUDIO_EXPORT_DRIVER: "azuracast", AI_STUDIO_EXPORT_PREFIX: "ai-studio" });
  type Call = { method: string; url: string; body: Record<string, unknown> };
  function fakeAzura(opts: { mkdirStatus?: number; uploadStatus?: number } = {}) {
    const calls: Call[] = [];
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      calls.push({ method: init?.method ?? "GET", url: String(input), body });
      const isDir = String(input).endsWith("/files/directory");
      const status = isDir ? (opts.mkdirStatus ?? 200) : (opts.uploadStatus ?? 200);
      return new Response("{}", { status });
    }) as typeof fetch;
    return { client: new AzuraClient({ baseUrl: "https://radio.example.com", stationId: "stereo_face", apiKey: "CLAVE-SECRETA" }, fetchImpl), calls };
  }

  it("por defecto envía solo el MP3, a una carpeta plana por tipo, creando las carpetas", async () => {
    expect(az().formats).toEqual(["mp3"]);
    const { wavAsset } = await finishedJob();
    const { client, calls } = fakeAzura();
    const r = await approveAsset(db.db, admin, wavAsset.id, { category: "comercial", name: "Spot Verano" }, root, az(), client);
    expect(Object.fromEntries(r.files.map((f) => [f.format, f.status]))).toEqual({ mp3: "done", wav: "skipped" });
    const dirs = calls.filter((c) => c.url.endsWith("/files/directory")).map((c) => c.body);
    expect(dirs).toEqual([{ currentDirectory: "", newDirectory: "ai-studio" }, { currentDirectory: "ai-studio", newDirectory: "comerciales" }]);
    const up = calls.filter((c) => c.url.endsWith("/api/station/stereo_face/files"));
    expect(up).toHaveLength(1);
    expect(up[0]!.body.path).toMatch(/^ai-studio\/comerciales\/\d{4}-\d{2}-\d{2}-spot-verano-[0-9a-f]{8}\.mp3$/);
    expect(Buffer.from(up[0]!.body.file as string, "base64").length).toBeGreaterThan(1000);
    expect(JSON.stringify(r)).not.toContain("CLAVE-SECRETA");
    const [wavRow] = await db.db.select().from(aiAssets).where(eq(aiAssets.id, wavAsset.id));
    expect(wavRow).toMatchObject({ approved: true, category: "comercial" });
  });

  it("si la carpeta ya existe sigue; si AzuraCast rechaza la clave, queda el error sin la clave y se reintenta", async () => {
    const { wavAsset } = await finishedJob();
    const denied = fakeAzura({ mkdirStatus: 500, uploadStatus: 403 });
    const r = await approveAsset(db.db, admin, wavAsset.id, { category: "jingle" }, root, az(), denied.client);
    const mp3 = r.files.find((f) => f.format === "mp3")!;
    expect(mp3.status).toBe("failed");
    expect(mp3.error).toMatch(/Clave API no válida/);
    expect(JSON.stringify(r)).not.toContain("CLAVE-SECRETA");
    const ok = fakeAzura({ mkdirStatus: 500 }); // la carpeta "ya existe" (error al crearla) pero la subida funciona
    const retry = await approveAsset(db.db, admin, wavAsset.id, { category: "jingle" }, root, az(), ok.client);
    expect(retry.files.find((f) => f.format === "mp3")!.status).toBe("done");
  });

  it("sin clave de AzuraCast en los ajustes del estudio, falla con un mensaje claro y el estado lo advierte", async () => {
    const { wavAsset } = await finishedJob();
    const r = await approveAsset(db.db, admin, wavAsset.id, { category: "jingle" }, root, az());
    expect(r.files.find((f) => f.format === "mp3")).toMatchObject({ status: "failed", error: expect.stringMatching(/clave de AzuraCast/) });
    process.env.AI_STUDIO_EXPORT_DRIVER = "azuracast";
    try {
      expect((await getStudioStatus(db.db, admin)).export).toMatchObject({ driver: "azuracast", problem: expect.stringMatching(/clave/) });
      await saveStudioConfig(db.db, admin, { baseUrl: "https://radio.example.com", stationId: "stereo_face", apiKey: "otra-clave" });
      expect((await getStudioStatus(db.db, admin)).export).toMatchObject({ problem: null, destination: expect.stringContaining("estación stereo_face") });
    } finally {
      delete process.env.AI_STUDIO_EXPORT_DRIVER;
    }
  });

  it("el prefijo no puede salirse de la carpeta", () => {
    expect(exportConfigProblem({ ...az(), prefix: "../otra" })).toMatch(/PREFIX/);
    expect(exportConfigProblem(az())).toBeNull();
  });
});
