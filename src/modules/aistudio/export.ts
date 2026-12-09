import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { DomainError } from "@/lib/errors";
import type { AzuraClient } from "@/modules/studio/azuracast";
import type { ExportSettings } from "./config";

export const EXPORT_CATEGORIES = ["jingle", "comercial", "locucion", "otro"] as const;
export type ExportCategory = (typeof EXPORT_CATEGORIES)[number];
export const CATEGORY_FOLDER: Record<ExportCategory, string> = { jingle: "jingles", comercial: "comerciales", locucion: "locuciones", otro: "otros" };

export const slug = (s: string): string =>
  s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);

/** Ruta relativa dentro del destino: `<prefijo>/jingles/2026/12/2026-12-09-mi-jingle-1a2b3c4d.wav`. Solo caracteres seguros. */
export function exportKey(settings: ExportSettings, category: ExportCategory, name: string, id: string, ext: "wav" | "mp3", now = new Date()): string {
  const yyyy = String(now.getUTCFullYear());
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(now.getUTCDate()).padStart(2, "0");
  const file = [`${yyyy}-${mm}-${dd}`, slug(name) || category, id.replace(/-/g, "").slice(0, 8)].join("-");
  // AzuraCast: una carpeta plana por tipo (la biblioteca se navega mejor sin año/mes).
  const dated = settings.driver === "azuracast" ? [] : [yyyy, mm];
  return [settings.prefix, CATEGORY_FOLDER[category], ...dated, `${file}.${ext}`].filter(Boolean).join("/");
}

/** Texto para mostrar el destino sin revelar secretos (la URL SAS nunca sale del servidor). */
export function describeDestination(s: ExportSettings, azura?: { stationId: string }): string | null {
  if (s.driver === "azuracast") return azura ? `AzuraCast · estación ${azura.stationId} · ${s.prefix || "(raíz)"}/ · ${s.formats.join("+").toUpperCase()}` : null;
  if (s.driver === "folder") return s.dir ? `${s.dir}${s.prefix ? `/${s.prefix}` : ""}` : null;
  if (s.driver === "azure-blob") {
    try {
      const u = new URL(s.sasUrl);
      return `Azure Blob · ${u.hostname}${u.pathname.replace(/\/$/, "")}${s.prefix ? `/${s.prefix}` : ""}`;
    } catch {
      return null;
    }
  }
  return null;
}

/** Comprueba que el destino esté bien configurado; devuelve el motivo si no. */
export function exportConfigProblem(s: ExportSettings): string | null {
  if (s.driver === "off") return null;
  if (s.driver === "azuracast") return /^[A-Za-z0-9 ._/-]{0,60}$/.test(s.prefix) && !s.prefix.includes("..") ? null : "AI_STUDIO_EXPORT_PREFIX solo admite letras, números, espacios, guion, punto y barra.";
  if (s.driver === "folder") return path.isAbsolute(s.dir) ? null : "AI_STUDIO_EXPORT_DIR debe ser una ruta absoluta.";
  try {
    const u = new URL(s.sasUrl);
    if (u.protocol !== "https:" && !(u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1"))) return "La URL SAS de Azure debe ser https.";
    if (u.pathname.replace(/\//g, "") === "") return "La URL SAS debe apuntar a un contenedor (https://cuenta.blob.core.windows.net/contenedor?sas).";
    if (!u.search) return "Falta el token SAS en AI_STUDIO_AZURE_SAS_URL.";
    return null;
  } catch {
    return "AI_STUDIO_AZURE_SAS_URL no es una URL válida.";
  }
}

/** Envía un archivo al destino. Idempotente: si ya existe (misma clave) cuenta como enviado. Devuelve la ruta final. */
export async function sendToDestination(s: ExportSettings, key: string, bytes: Uint8Array, mime: string, azura?: AzuraClient): Promise<string> {
  const problem = exportConfigProblem(s);
  if (problem) throw new DomainError("export_misconfigured", problem);
  if (s.driver === "azuracast") {
    if (!azura) throw new DomainError("export_misconfigured", "Falta el cliente de AzuraCast.");
    let parent = "";
    for (const dir of key.split("/").slice(0, -1)) {
      await azura.mkdir(parent, dir).catch(() => undefined); // si la carpeta ya existe no es un error; si falla de verdad, falla la subida
      parent = parent ? `${parent}/${dir}` : dir;
    }
    try {
      await azura.uploadFile(key, bytes);
    } catch (e) {
      throw new DomainError("export_failed", e instanceof DomainError ? e.message : "No se pudo subir a AzuraCast.");
    }
    return `AzuraCast:${key}`;
  }
  if (s.driver === "folder") {
    const base = path.resolve(s.dir);
    const target = path.resolve(base, key);
    if (target !== base && !target.startsWith(base + path.sep)) throw new DomainError("export_bad_path", "Ruta de destino no válida.");
    await mkdir(path.dirname(target), { recursive: true });
    try {
      await writeFile(target, bytes, { flag: "wx" });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw new DomainError("export_failed", `No se pudo escribir en la carpeta de destino (${(e as NodeJS.ErrnoException).code ?? "error"}).`);
    }
    return target;
  }
  const u = new URL(s.sasUrl);
  const container = u.pathname.replace(/\/+$/, "");
  const blobPath = key.split("/").map(encodeURIComponent).join("/");
  const url = `${u.origin}${container}/${blobPath}${u.search}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: "PUT",
      headers: { "x-ms-blob-type": "BlockBlob", "x-ms-version": "2023-11-03", "content-type": mime, "if-none-match": "*" },
      body: Buffer.from(bytes),
      signal: AbortSignal.timeout(120_000),
    });
  } catch (e) {
    throw new DomainError("export_failed", `No se pudo conectar con Azure (${(e as Error).name}).`);
  }
  if (res.status === 201 || res.status === 200 || res.status === 409 || res.status === 412) return `${container.replace(/^\//, "")}/${key}`;
  throw new DomainError("export_failed", `Azure respondió ${res.status}${res.status === 403 ? " (revisa que el SAS tenga permiso de escritura y no haya vencido)" : ""}.`);
}
