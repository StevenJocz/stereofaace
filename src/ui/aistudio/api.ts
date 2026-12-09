import type { JobView } from "@/modules/aistudio/jobs";
import type { StudioStatus } from "@/modules/aistudio/nodes";
import type { VoiceView } from "@/modules/aistudio/voices";

export type { JobView, StudioStatus, VoiceView };

/** Respuesta de error legible: el servidor siempre devuelve `{ error }` con un mensaje seguro. */
export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, cache: "no-store", headers: init?.body && !(init.body instanceof FormData) ? { "content-type": "application/json", ...init.headers } : init?.headers });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
  return data;
}

export const fmtDuration = (s: number | null | undefined): string => {
  if (s == null || !Number.isFinite(s)) return "–";
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return m > 0 ? `${m}:${r.toFixed(1).padStart(4, "0")}` : `${r.toFixed(1)} s`;
};

export const fmtBytes = (n: number): string => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export const STATUS_LABEL: Record<string, string> = {
  queued: "En cola",
  running: "Generando",
  succeeded: "Listo",
  failed: "Falló",
  cancelled: "Cancelado",
};
