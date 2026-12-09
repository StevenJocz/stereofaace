import type { Db } from "@/lib/db";
import type { Actor } from "@/lib/rbac";
import { approveAsset } from "./approval";
import { createBrand, deleteBrand, listBrands, updateBrand } from "./brands";
import { deleteCreation, saveCreation } from "./creations";
import { createStyleReference, deleteAsset, deleteStyleReference, listStyleReferences, parseRange, readAssetForAdmin, readReferenceForNode, storeNodeAsset } from "./assets";
import { MAX_ASSET_BYTES, MAX_REFERENCE_BYTES } from "./config";
import { cancelJob, claimJob, completeJob, createTtsJob, failJob, getJob, listJobs, recoverStaleJobs, renewLease, reportProgress } from "./jobs";
import { adminGuard, json, nodeGuard, readBody, reply } from "./http";
import { createNode, getStudioStatus, recordHeartbeat, revokeNode } from "./nodes";
import { createReferenceVoice, deleteReferenceVoice, listVoices, setVoiceFavorite } from "./voices";
import { voiceFavoriteSchema } from "./contracts";
import { z } from "zod";

const uuid = z.uuid();
const MAX_JSON = 64 * 1024;

async function readJson(request: Request): Promise<unknown | Response> {
  const body = await readBody(request, MAX_JSON);
  if (body instanceof Response) return body;
  try {
    return JSON.parse(new TextDecoder().decode(body));
  } catch {
    return reply(400, "JSON no válido.");
  }
}

const badId = () => reply(400, "Identificador no válido.");

// ------------------------------------------------------------------ administrador

export const statusHandler = (db: Db, actor: Actor | null, request: Request) =>
  adminGuard(actor, request, async () => json({ status: await getStudioStatus(db, actor) }));

export const jobsListHandler = (db: Db, actor: Actor | null, request: Request) =>
  adminGuard(actor, request, async () => {
    const kind = new URL(request.url).searchParams.get("kind");
    return json({ jobs: await listJobs(db, actor, 30, kind === "tts" || kind === "creation" ? kind : undefined) });
  });

export const jobCreateHandler = (db: Db, actor: Actor | null, request: Request) =>
  adminGuard(actor, request, async () => {
    const body = await readJson(request);
    if (body instanceof Response) return body;
    return json({ job: await createTtsJob(db, actor, body) }, 201);
  });

export const jobGetHandler = (db: Db, actor: Actor | null, request: Request, id: string) =>
  adminGuard(actor, request, async () => (uuid.safeParse(id).success ? json({ job: await getJob(db, actor, id) }) : badId()));

export const jobCancelHandler = (db: Db, actor: Actor | null, request: Request, id: string) =>
  adminGuard(actor, request, async () => (uuid.safeParse(id).success ? json({ job: await cancelJob(db, actor, id) }) : badId()));

export const voicesListHandler = (db: Db, actor: Actor | null, request: Request) =>
  adminGuard(actor, request, async () => json({ voices: await listVoices(db, actor) }));

export const voiceCreateHandler = (db: Db, actor: Actor | null, request: Request, root?: string) =>
  adminGuard(actor, request, async () => {
    const declared = Number(request.headers.get("content-length"));
    if (!Number.isFinite(declared) || declared <= 0) return reply(411, "Falta el tamaño del contenido.");
    if (declared > MAX_REFERENCE_BYTES + 64 * 1024) return reply(413, "El contenido es demasiado grande.");
    const form = await request.formData().catch(() => null);
    const file = form?.get("sample");
    if (!form || !(file instanceof File)) return reply(400, "Adjunta la muestra de audio.");
    const meta = {
      name: form.get("name"),
      gender: form.get("gender"),
      language: form.get("language"),
      accent: form.get("accent") ?? "",
      description: form.get("description") ?? "",
      consentHolder: form.get("consentHolder"),
      consentStatement: form.get("consentStatement"),
      consentConfirmed: form.get("consentConfirmed") === "true",
    };
    return json({ voice: await createReferenceVoice(db, actor, meta, file, root) }, 201);
  });

export const voicePatchHandler = (db: Db, actor: Actor | null, request: Request, id: string) =>
  adminGuard(actor, request, async () => {
    if (!uuid.safeParse(id).success) return badId();
    const body = await readJson(request);
    if (body instanceof Response) return body;
    await setVoiceFavorite(db, actor, id, voiceFavoriteSchema.parse(body).favorite);
    return json({ ok: true });
  });

export const voiceDeleteHandler = (db: Db, actor: Actor | null, request: Request, id: string, root?: string) =>
  adminGuard(actor, request, async () => {
    if (!uuid.safeParse(id).success) return badId();
    await deleteReferenceVoice(db, actor, id, root);
    return json({ ok: true });
  });

export const nodeCreateHandler = (db: Db, actor: Actor | null, request: Request) =>
  adminGuard(actor, request, async () => {
    const body = await readJson(request);
    if (body instanceof Response) return body;
    const { node, token } = await createNode(db, actor, body);
    return json({ node, token }, 201);
  });

export const nodeRevokeHandler = (db: Db, actor: Actor | null, request: Request, id: string) =>
  adminGuard(actor, request, async () => {
    if (!uuid.safeParse(id).success) return badId();
    await revokeNode(db, actor, id);
    return json({ ok: true });
  });

/** Reproducción y descarga del audio (con Range para poder avanzar en el reproductor). */
export const assetGetHandler = (db: Db, actor: Actor | null, request: Request, id: string, root?: string) =>
  adminGuard(actor, request, async () => {
    if (!uuid.safeParse(id).success) return badId();
    const file = await readAssetForAdmin(db, actor, id, root);
    const url = new URL(request.url);
    const headers: Record<string, string> = {
      "content-type": file.mime,
      "accept-ranges": "bytes",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    };
    if (url.searchParams.get("download") === "1") headers["content-disposition"] = `attachment; filename="stereoface-${file.id.slice(0, 8)}.${file.format}"`;
    const range = parseRange(request.headers.get("range"), file.bytes.length);
    if (range) {
      const part = file.bytes.subarray(range.start, range.end + 1);
      return new Response(new Uint8Array(part), {
        status: 206,
        headers: { ...headers, "content-range": `bytes ${range.start}-${range.end}/${file.bytes.length}`, "content-length": String(part.length) },
      });
    }
    return new Response(new Uint8Array(file.bytes), { status: 200, headers: { ...headers, "content-length": String(file.bytes.length) } });
  });

export const assetDeleteHandler = (db: Db, actor: Actor | null, request: Request, id: string, root?: string) =>
  adminGuard(actor, request, async () => {
    if (!uuid.safeParse(id).success) return badId();
    await deleteAsset(db, actor, id, root);
    return json({ ok: true });
  });

// ------------------------------------------------------------------ nodo

export const nodeHeartbeatHandler = (db: Db, request: Request) =>
  nodeGuard(db, request, async (node) => {
    const body = await readJson(request);
    if (body instanceof Response) return body;
    await recordHeartbeat(db, node.id, body);
    await recoverStaleJobs(db);
    const active = (body as { activeJobId?: string | null }).activeJobId ?? null;
    return json({ ok: true, cancel: await renewLease(db, node.id, active) });
  });

export const nodeClaimHandler = (db: Db, request: Request) =>
  nodeGuard(db, request, async (node) => {
    const body = await readJson(request);
    if (body instanceof Response) return body;
    const job = await claimJob(db, node.id, body);
    return job ? json({ job }) : new Response(null, { status: 204 });
  });

export const nodeProgressHandler = (db: Db, request: Request, jobId: string) =>
  nodeGuard(db, request, async (node) => {
    if (!uuid.safeParse(jobId).success) return badId();
    const body = await readJson(request);
    if (body instanceof Response) return body;
    return json(await reportProgress(db, node.id, jobId, body));
  });

export const nodeAssetPutHandler = (db: Db, request: Request, jobId: string, root?: string) =>
  nodeGuard(db, request, async (node) => {
    if (!uuid.safeParse(jobId).success) return badId();
    const bytes = await readBody(request, MAX_ASSET_BYTES);
    if (bytes instanceof Response) return bytes;
    const query = Object.fromEntries(new URL(request.url).searchParams);
    return json(await storeNodeAsset(db, node.id, jobId, query, bytes, root), 201);
  });

export const nodeCompleteHandler = (db: Db, request: Request, jobId: string) =>
  nodeGuard(db, request, async (node) => {
    if (!uuid.safeParse(jobId).success) return badId();
    const body = await readJson(request);
    if (body instanceof Response) return body;
    await completeJob(db, node.id, jobId, body);
    return json({ ok: true });
  });

export const nodeFailHandler = (db: Db, request: Request, jobId: string) =>
  nodeGuard(db, request, async (node) => {
    if (!uuid.safeParse(jobId).success) return badId();
    const body = await readJson(request);
    if (body instanceof Response) return body;
    return json(await failJob(db, node.id, jobId, body));
  });

export const nodeReferenceHandler = (db: Db, request: Request, assetId: string, root?: string) =>
  nodeGuard(db, request, async (node) => {
    if (!uuid.safeParse(assetId).success) return badId();
    const file = await readReferenceForNode(db, node.id, assetId, root);
    return new Response(new Uint8Array(file.bytes), { headers: { "content-type": file.mime, "content-length": String(file.bytes.length), "cache-control": "private, no-store" } });
  });

// ------------------------------------------------------------ aprobar y enviar / audio de referencia de estilo

export const assetApproveHandler = (db: Db, actor: Actor | null, request: Request, id: string, root?: string) =>
  adminGuard(actor, request, async () => {
    if (!uuid.safeParse(id).success) return badId();
    const body = await readJson(request);
    return json({ result: await approveAsset(db, actor, id, body, root) });
  });

export const styleRefsListHandler = (db: Db, actor: Actor | null, request: Request) =>
  adminGuard(actor, request, async () => json({ references: await listStyleReferences(db, actor) }));

export const styleRefCreateHandler = (db: Db, actor: Actor | null, request: Request, root?: string) =>
  adminGuard(actor, request, async () => {
    const declared = Number(request.headers.get("content-length"));
    if (!Number.isFinite(declared) || declared <= 0) return reply(411, "Falta el tamaño del contenido.");
    if (declared > MAX_REFERENCE_BYTES + 64 * 1024) return reply(413, "El contenido es demasiado grande.");
    const form = await request.formData().catch(() => null);
    const file = form?.get("audio");
    if (!form || !(file instanceof File)) return reply(400, "Adjunta el audio de referencia (MP3 o WAV).");
    const meta = { name: form.get("name"), rightsConfirmed: form.get("rightsConfirmed") === "true" };
    return json({ reference: await createStyleReference(db, actor, meta, file, root) }, 201);
  });

export const styleRefDeleteHandler = (db: Db, actor: Actor | null, request: Request, id: string, root?: string) =>
  adminGuard(actor, request, async () => {
    if (!uuid.safeParse(id).success) return badId();
    await deleteStyleReference(db, actor, id, root);
    return json({ ok: true });
  });

// ------------------------------------------------------------ creaciones del navegador y marcas

export const creationCreateHandler = (db: Db, actor: Actor | null, request: Request, root?: string) =>
  adminGuard(actor, request, async () => {
    const declared = Number(request.headers.get("content-length"));
    if (!Number.isFinite(declared) || declared <= 0) return reply(411, "Falta el tamaño del contenido.");
    if (declared > 2 * MAX_ASSET_BYTES + 64 * 1024) return reply(413, "El contenido es demasiado grande.");
    const form = await request.formData().catch(() => null);
    const wav = form?.get("wav"), mp3 = form?.get("mp3");
    if (!form || !(wav instanceof File) || !(mp3 instanceof File)) return reply(400, "Adjunta el WAV y el MP3.");
    const meta = { name: form.get("name"), source: form.get("source"), lufs: form.get("lufs") ?? undefined };
    return json(await saveCreation(db, actor, meta, wav, mp3, root), 201);
  });

export const creationDeleteHandler = (db: Db, actor: Actor | null, request: Request, id: string, root?: string) =>
  adminGuard(actor, request, async () => {
    if (!uuid.safeParse(id).success) return badId();
    await deleteCreation(db, actor, id, root);
    return json({ ok: true });
  });

export const brandsListHandler = (db: Db, actor: Actor | null, request: Request) =>
  adminGuard(actor, request, async () => json({ brands: await listBrands(db, actor) }));

export const brandCreateHandler = (db: Db, actor: Actor | null, request: Request) =>
  adminGuard(actor, request, async () => {
    const body = await readJson(request);
    if (body instanceof Response) return body;
    return json({ brand: await createBrand(db, actor, body) }, 201);
  });

export const brandUpdateHandler = (db: Db, actor: Actor | null, request: Request, id: string) =>
  adminGuard(actor, request, async () => {
    if (!uuid.safeParse(id).success) return badId();
    const body = await readJson(request);
    if (body instanceof Response) return body;
    return json({ brand: await updateBrand(db, actor, id, body) });
  });

export const brandDeleteHandler = (db: Db, actor: Actor | null, request: Request, id: string) =>
  adminGuard(actor, request, async () => {
    if (!uuid.safeParse(id).success) return badId();
    await deleteBrand(db, actor, id);
    return json({ ok: true });
  });
