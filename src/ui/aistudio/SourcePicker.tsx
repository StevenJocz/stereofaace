"use client";

import { useEffect, useRef, useState } from "react";
import type { Pcm } from "@/modules/aistudio/dsp";
import { api, fmtDuration, type JobView } from "./api";
import { decodeToPcm, loadPcmFromUrl } from "./audioTools";

type Option = { assetId: string; label: string; sub: string };

/** Elegir un audio: de lo ya generado en AI Studio o subiendo un archivo. Todo se procesa en este navegador. */
export function SourcePicker({ label, hint, onPcm, onClear, current }: { label: string; hint?: string; onPcm: (pcm: Pcm, name: string) => void; onClear?: () => void; current: string | null }) {
  const [options, setOptions] = useState<Option[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    api<{ jobs: JobView[] }>("/api/ai-studio/jobs")
      .then(({ jobs }) => {
        if (!alive) return;
        const list: Option[] = [];
        for (const j of jobs) {
          if (j.status !== "succeeded") continue;
          const p = j.params as { text?: string; name?: string };
          for (const a of j.assets.filter((x) => x.format === "wav")) {
            list.push({ assetId: a.id, label: (j.kind === "creation" ? p.name : p.text) ?? "Audio", sub: `${j.kind === "creation" ? "Creación" : `Versión ${a.variant + 1}`} · ${fmtDuration(a.durationSec)} · ${new Date(j.createdAt).toLocaleDateString("es-CO")}` });
          }
        }
        setOptions(list);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  async function run(task: () => Promise<{ pcm: Pcm; name: string }>) {
    setBusy(true);
    setError(null);
    try {
      const { pcm, name } = await task();
      onPcm(pcm, name);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar el audio.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className="grid gap-2" disabled={busy}>
      <legend className="mono muted mb-1">{label}</legend>
      {hint && <p className="mono muted text-[0.74rem]">{hint}</p>}
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 basis-56">
          <label className="mono muted block text-[0.72rem]" htmlFor={`hist-${label}`}>
            De lo que ya generé
          </label>
          <select
            id={`hist-${label}`}
            className="input w-full"
            value=""
            onChange={(e) => {
              const o = options.find((x) => x.assetId === e.target.value);
              if (o) void run(async () => ({ pcm: await loadPcmFromUrl(`/api/ai-studio/assets/${o.assetId}`), name: o.label.slice(0, 60) }));
            }}
          >
            <option value="">{options.length ? "Elegir del historial…" : "Aún no hay audios en el historial"}</option>
            {options.map((o) => (
              <option key={o.assetId} value={o.assetId}>
                {o.label.slice(0, 50)} · {o.sub}
              </option>
            ))}
          </select>
        </div>
        <div>
          <input
            ref={input}
            type="file"
            accept="audio/*,.wav,.mp3,.ogg,.m4a,.flac"
            className="sr-only"
            aria-label={`Subir archivo: ${label}`}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void run(async () => ({ pcm: await decodeToPcm(await f.arrayBuffer()), name: f.name.replace(/\.[^.]+$/, "").slice(0, 60) }));
            }}
          />
          <button type="button" className="btn" onClick={() => input.current?.click()}>
            Subir archivo
          </button>
        </div>
        {current && onClear && (
          <button type="button" className="btn" onClick={onClear}>
            Quitar
          </button>
        )}
      </div>
      {busy && (
        <p className="mono muted" role="status">
          Leyendo el audio…
        </p>
      )}
      {current && !busy && <p className="mono text-accent-ink">Cargado: {current}</p>}
      {error && (
        <p role="alert" className="mono text-[#ff8a8a]">
          {error}
        </p>
      )}
    </fieldset>
  );
}
