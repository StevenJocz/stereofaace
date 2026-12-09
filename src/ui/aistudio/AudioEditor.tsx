"use client";

import { useMemo, useState } from "react";
import { applyGain, durationOf, fade, integratedLufs, normalizeToLufs, peakDb, trim, type Pcm } from "@/modules/aistudio/dsp";
import { fmtDuration } from "./api";
import { CreationsList } from "./CreationsList";
import { ResultPanel, type ResultStats } from "./ResultPanel";
import { SourcePicker } from "./SourcePicker";
import { useDebounced } from "./useDebounced";

type Settings = { start: number; end: number; fadeIn: number; fadeOut: number; gainDb: number; normalize: boolean; targetLufs: number };

function Num({ id, label, value, onChange, min, max, step, suffix, hint }: { id: string; label: string; value: number; onChange: (n: number) => void; min: number; max: number; step: number; suffix?: string; hint?: string }) {
  return (
    <div>
      <label htmlFor={id} className="mono muted block">
        {label}
      </label>
      <div className="flex items-center gap-2">
        <input id={id} type="number" className="input w-28 tabular-nums" min={min} max={max} step={step} value={Number.isFinite(value) ? value : 0} onChange={(e) => onChange(Number(e.target.value))} />
        {suffix && <span className="mono muted">{suffix}</span>}
      </div>
      {hint && <p className="mono muted mt-0.5 text-[0.72rem]">{hint}</p>}
    </div>
  );
}

/** Editor: recortar, fundidos, ganancia y normalización de sonoridad. Se calcula en este navegador; nada sale hasta que guardas. */
export function AudioEditor() {
  const [src, setSrc] = useState<{ pcm: Pcm; name: string } | null>(null);
  const [s, setS] = useState<Settings>({ start: 0, end: 0, fadeIn: 0, fadeOut: 0, gainDb: 0, normalize: true, targetLufs: -16 });
  const [saves, setSaves] = useState(0);
  const set = (patch: Partial<Settings>) => setS((x) => ({ ...x, ...patch }));
  const d = useDebounced(s, 300);
  const total = src ? durationOf(src.pcm) : 0;

  const original = useMemo(() => (src ? { lufs: integratedLufs(src.pcm), peak: peakDb(src.pcm) } : null), [src]);

  const out = useMemo(() => {
    if (!src) return null;
    const end = d.end > 0 && d.end > d.start ? Math.min(d.end, total) : total;
    let p = trim(src.pcm, Math.max(0, d.start), end);
    if (durationOf(p) < 0.3) return { error: "El tramo elegido dura menos de 0,3 s." as const };
    p = applyGain(p, d.gainDb);
    p = fade(p, d.fadeIn, d.fadeOut);
    const n = normalizeToLufs(p, d.normalize ? d.targetLufs : null, -1);
    const notes: string[] = [];
    if (d.normalize && n.lufsBefore == null) notes.push("No se pudo medir la sonoridad (muy corto o en silencio): no se normalizó.");
    if (n.limitedByCeiling) notes.push(`El pico no deja llegar a ${d.targetLufs} LUFS sin distorsionar: quedó en ${n.lufsAfter?.toFixed(1)} LUFS. Este editor no comprime.`);
    if (d.gainDb > 0 && peakDb(p) > 0) notes.push("La ganancia manual satura (pico sobre 0 dBFS).");
    const stats: ResultStats = { durationSec: durationOf(n.pcm), lufs: n.lufsAfter, peakDb: n.peakAfterDb };
    return { pcm: n.pcm, stats, notes };
  }, [src, d, total]);

  const pending = s !== d;
  const result = out && "pcm" in out ? out : null;

  return (
    <div className="grid gap-6">
      <SourcePicker
        label="Audio a editar"
        hint="Máximo 10 min. Se procesa aquí; el original no se modifica."
        current={src ? `${src.name} · ${fmtDuration(total)}` : null}
        onClear={() => setSrc(null)}
        onPcm={(pcm, name) => {
          setSrc({ pcm, name });
          setS((x) => ({ ...x, start: 0, end: Math.round(durationOf(pcm) * 100) / 100 }));
        }}
      />

      {src && (
        <>
          {original && (
            <p className="mono muted">
              Original: {fmtDuration(total)} · {original.lufs != null ? `${original.lufs.toFixed(1)} LUFS` : "LUFS sin medir"} · pico {Number.isFinite(original.peak) ? `${original.peak.toFixed(1)} dBFS` : "–"}
            </p>
          )}
          <fieldset className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <legend className="mono muted mb-2">Ajustes</legend>
            <Num id="ed-start" label="Inicio" value={s.start} onChange={(n) => set({ start: n })} min={0} max={total} step={0.05} suffix="s" />
            <Num id="ed-end" label="Final" value={s.end} onChange={(n) => set({ end: n })} min={0} max={total} step={0.05} suffix="s" hint={`Dura ${total.toFixed(2)} s`} />
            <Num id="ed-gain" label="Ganancia" value={s.gainDb} onChange={(n) => set({ gainDb: n })} min={-24} max={24} step={0.5} suffix="dB" />
            <Num id="ed-fi" label="Fundido de entrada" value={s.fadeIn} onChange={(n) => set({ fadeIn: n })} min={0} max={10} step={0.05} suffix="s" />
            <Num id="ed-fo" label="Fundido de salida" value={s.fadeOut} onChange={(n) => set({ fadeOut: n })} min={0} max={10} step={0.05} suffix="s" />
            <div>
              <label className="mono muted flex items-center gap-2" htmlFor="ed-norm">
                <input id="ed-norm" type="checkbox" checked={s.normalize} onChange={(e) => set({ normalize: e.target.checked })} />
                Normalizar sonoridad
              </label>
              <div className="mt-1 flex items-center gap-2">
                <input aria-label="Objetivo de sonoridad" type="number" className="input w-28 tabular-nums" min={-30} max={-9} step={0.5} disabled={!s.normalize} value={s.targetLufs} onChange={(e) => set({ targetLufs: Number(e.target.value) })} />
                <span className="mono muted">LUFS · techo −1 dBFS</span>
              </div>
            </div>
          </fieldset>

          {pending && (
            <p className="mono muted" role="status">
              Calculando…
            </p>
          )}
          {out && "error" in out && (
            <p role="alert" className="mono text-[#ff8a8a]">
              {out.error}
            </p>
          )}
          <ResultPanel pcm={result?.pcm ?? null} stats={result?.stats ?? null} notes={result?.notes ?? []} source="editor" defaultName={`${src.name} (editado)`} onSaved={() => setSaves((n) => n + 1)} />
        </>
      )}

      <CreationsList key={saves} source="editor" />
    </div>
  );
}
