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
