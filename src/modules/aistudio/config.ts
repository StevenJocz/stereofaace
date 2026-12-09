/**
 * Configuración del módulo. El módulo completo se puede apagar con `AI_STUDIO_ENABLED=0` (por defecto está
 * apagado): sin la variable, el menú no aparece, las rutas responden 404 y StereoFace funciona como siempre.
 */
export const isAiStudioEnabled = (): boolean => process.env.AI_STUDIO_ENABLED === "1";

/** Carpeta privada de los audios generados (fuera del almacenamiento público de medios y fuera de Git). */
export const AI_STUDIO_ROOT = process.env.AI_STUDIO_ROOT ?? "/data/ai-studio";

/** Segundos sin señal tras los cuales el nodo se considera desconectado. */
export const NODE_OFFLINE_AFTER_SEC = 60;
/** Duración del arrendamiento de un trabajo: el nodo lo renueva con cada progreso y latido. */
export const JOB_LEASE_SEC = 90;
/** Tamaño máximo de un audio subido por el nodo o una muestra de referencia. */
export const MAX_ASSET_BYTES = 80 * 1024 * 1024;
export const MAX_REFERENCE_BYTES = 25 * 1024 * 1024;

/**
 * Destino de los audios aprobados. Por defecto apagado: aprobar solo marca el audio.
 *  - `folder`: copia a una carpeta del servidor (AI_STUDIO_EXPORT_DIR, ruta absoluta; puede ser un volumen montado).
 *  - `azure-blob`: sube a un contenedor de Azure Blob Storage con una URL SAS (AI_STUDIO_AZURE_SAS_URL, solo en el entorno).
 * AI_STUDIO_EXPORT_PREFIX es la carpeta dentro del destino (p. ej. `ai-studio`). Nunca se escribe en la biblioteca ni en la
 * programación de la radio: allí el contenido entra solo cuando alguien lo importa a propósito.
 */
export type ExportSettings = { driver: "off" | "folder" | "azure-blob"; dir: string; sasUrl: string; prefix: string };
export function exportSettings(env: Record<string, string | undefined> = process.env): ExportSettings {
  const d = (env.AI_STUDIO_EXPORT_DRIVER ?? "off").trim();
  return {
    driver: d === "folder" || d === "azure-blob" ? d : "off",
    dir: (env.AI_STUDIO_EXPORT_DIR ?? "").trim(),
    sasUrl: (env.AI_STUDIO_AZURE_SAS_URL ?? "").trim(),
    prefix: (env.AI_STUDIO_EXPORT_PREFIX ?? "ai-studio").trim().replace(/^\/+|\/+$/g, ""),
  };
}
