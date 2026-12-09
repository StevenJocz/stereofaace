"use client";

import { useCallback, useState } from "react";
import { api, fmtBytes, fmtDuration, type JobView, type StudioStatus } from "./api";
import { ApproveBar } from "./ApproveBar";
import { AudioClip } from "./AudioClip";
import { usePolling } from "./usePolling";

/** Audios hechos en el navegador y guardados: reproducir, descargar, aprobar (envía a AzuraCast) o borrar. */
export function CreationsList({ source }: { source: "jingle" | "editor" }) {
  const [jobs, setJobs] = useState<JobView[] | null>(null);
  const [status, setStatus] = useState<StudioStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [j, s] = await Promise.all([api<{ jobs: JobView[] }>("/api/ai-studio/jobs?kind=creation"), api<{ status: StudioStatus }>("/api/ai-studio/status")]);
    setJobs(j.jobs.filter((x) => (x.params as { source?: string }).source === source));
    setStatus(s.status);
  }, [source]);
  usePolling(load, 5000); // el padre lo remonta (key) al guardar, y así se refresca al instante

  async function remove(id: string, name: string) {
    if (!window.confirm(`¿Borrar «${name}»? Se eliminan el WAV y el MP3 de este servidor (lo ya enviado a la radio no se toca).`)) return;
    try {
      await api(`/api/ai-studio/creations/${id}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo borrar.");
    }
  }

  return (
    <section aria-labelledby={`mine-${source}`} className="mt-10">
      <h2 id={`mine-${source}`} className="display text-[1.2rem]">
        Mis creaciones
      </h2>
      {error && (
        <p role="alert" className="mono mt-2 text-[#ff8a8a]">
          {error}
        </p>
      )}
      {jobs === null && (
        <p className="mono muted mt-2" role="status">
          Cargando…
        </p>
      )}
      {jobs && jobs.length === 0 && <p className="mono muted mt-2">Todavía no has guardado nada aquí.</p>}
      <ul className="mt-3 grid gap-4">
        {(jobs ?? []).map((j) => {
          const wav = j.assets.find((a) => a.format === "wav");
          const mp3 = j.assets.find((a) => a.format === "mp3");
          const name = (j.params as { name?: string }).name ?? "Sin nombre";
          if (!wav) return null;
          return (
            <li key={j.id} className="panel grid gap-3 p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p>
                  {name} <span className="mono muted">· {new Date(j.createdAt).toLocaleString("es-CO")}</span>
                </p>
                <button type="button" className="btn" onClick={() => remove(j.id, name)}>
                  Borrar
                </button>
              </div>
              <AudioClip src={`/api/ai-studio/assets/${wav.id}`} title={name} />
              <p className="mono muted flex flex-wrap gap-x-4 gap-y-1">
                <span>{fmtDuration(wav.durationSec)}</span>
                {wav.lufs != null && <span>{wav.lufs.toFixed(1)} LUFS</span>}
                <a className="text-accent-ink underline" href={`/api/ai-studio/assets/${wav.id}?download=1`}>
                  WAV · {fmtBytes(wav.bytes)}
                </a>
                {mp3 && (
                  <a className="text-accent-ink underline" href={`/api/ai-studio/assets/${mp3.id}?download=1`}>
                    MP3 · {fmtBytes(mp3.bytes)}
                  </a>
                )}
              </p>
              <ApproveBar files={j.assets} exportInfo={status?.export} onDone={load} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
