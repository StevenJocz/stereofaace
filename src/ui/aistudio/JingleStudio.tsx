"use client";

import { useMemo, useState } from "react";
import { DEFAULT_JINGLE, durationOf, mixJingle, normalizeToLufs, type JingleOptions, type Pcm } from "@/modules/aistudio/dsp";
import { fmtDuration } from "./api";
import { CreationsList } from "./CreationsList";
import { ResultPanel, type ResultStats } from "./ResultPanel";
import { SourcePicker } from "./SourcePicker";
import { useDebounced } from "./useDebounced";

type Mix = Pick<JingleOptions, "voiceStartSec" | "bedGainDb" | "duckDb" | "releaseMs" | "tailSec" | "bedFadeInSec" | "bedFadeOutSec" | "voiceGainDb"> & { targetLufs: number };

function Slider({ id, label, value, onChange, min, max, step, unit, hint }: { id: string; label: string; value: number; onChange: (n: number) => void; min: number; max: number; step: number; unit: string; hint?: string }) {
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <label htmlFor={id} className="mono muted">
          {label}
        </label>
        <output htmlFor={id} className="mono tabular-nums">
          {value.toFixed(step < 1 ? 1 : 0)} {unit}
        </output>
      </div>
      <input id={id} type="range" className="w-full accent-[var(--accent)]" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      {hint && <p className="mono muted mt-0.5 text-[0.72rem]">{hint}</p>}
    </div>
  );
}

/**
 * Jingle Studio: una locución (de Voice Studio o un archivo) sobre una cama musical que TÚ aportas; la música baja sola
 * mientras habla la voz (ducking). No genera música con IA: ese módulo necesita un modelo que aún no está instalado.
 */
export function JingleStudio() {
  const [voice, setVoice] = useState<{ pcm: Pcm; name: string } | null>(null);
  const [bed, setBed] = useState<{ pcm: Pcm; name: string } | null>(null);
  const [rights, setRights] = useState(false);
  const [m, setM] = useState<Mix>({ voiceStartSec: DEFAULT_JINGLE.voiceStartSec, bedGainDb: DEFAULT_JINGLE.bedGainDb, duckDb: DEFAULT_JINGLE.duckDb, releaseMs: DEFAULT_JINGLE.releaseMs, tailSec: DEFAULT_JINGLE.tailSec, bedFadeInSec: DEFAULT_JINGLE.bedFadeInSec, bedFadeOutSec: DEFAULT_JINGLE.bedFadeOutSec, voiceGainDb: 0, targetLufs: -14 });
  const [saves, setSaves] = useState(0);
  const set = (patch: Partial<Mix>) => setM((x) => ({ ...x, ...patch }));
  const d = useDebounced(m, 300);

  const out = useMemo(() => {
    if (!voice || !bed) return null;
    const { targetLufs, ...opt } = d;
    const mix = mixJingle(voice.pcm, bed.pcm, opt);
    const n = normalizeToLufs(mix.pcm, targetLufs, -1);
    const notes: string[] = [];
    if (mix.bedShortBySec > 0.05) notes.push(`La cama musical es ${mix.bedShortBySec.toFixed(1)} s más corta que el jingle: el final queda sin música. Usa una más larga o reduce la cola.`);
    if (n.lufsBefore == null) notes.push("No se pudo medir la sonoridad: no se normalizó.");
    if (n.limitedByCeiling) notes.push(`El pico no deja llegar a ${targetLufs} LUFS sin distorsionar: quedó en ${n.lufsAfter?.toFixed(1)} LUFS. Este estudio no comprime ni limita.`);
    if (mix.duckedFraction < 0.05) notes.push("La voz casi no se detectó (¿muy baja?): la música no bajó. Sube la ganancia de la voz.");
    const stats: ResultStats = { durationSec: durationOf(n.pcm), lufs: n.lufsAfter, peakDb: n.peakAfterDb };
    return { pcm: n.pcm, stats, notes };
  }, [voice, bed, d]);
  const pending = m !== d;

  return (
    <div className="grid gap-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <SourcePicker label="1 · Locución" hint="Elige una versión que ya generaste en Voice Studio o sube tu grabación." current={voice ? `${voice.name} · ${fmtDuration(durationOf(voice.pcm))}` : null} onClear={() => setVoice(null)} onPcm={(pcm, name) => setVoice({ pcm, name })} />
        <div className="grid gap-2">
          <SourcePicker label="2 · Cama musical" hint="Música que tú aportas. Aquí no se genera música con IA (ese módulo aún no tiene modelo)." current={bed ? `${bed.name} · ${fmtDuration(durationOf(bed.pcm))}` : null} onClear={() => setBed(null)} onPcm={(pcm, name) => setBed({ pcm, name })} />
          <label className="mono flex items-start gap-2 text-[0.8rem]">
            <input type="checkbox" className="mt-1" checked={rights} onChange={(e) => setRights(e.target.checked)} />
            <span>Tengo derechos para usar esta música en la emisora. Sin esto no se puede guardar.</span>
          </label>
        </div>
      </div>

      <fieldset className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <legend className="mono muted mb-2">Mezcla</legend>
        <Slider id="j-start" label="Entrada de la voz" value={m.voiceStartSec} onChange={(n) => set({ voiceStartSec: n })} min={0} max={8} step={0.1} unit="s" hint="Música sola antes de que hable." />
        <Slider id="j-bed" label="Nivel de la música" value={m.bedGainDb} onChange={(n) => set({ bedGainDb: n })} min={-24} max={6} step={0.5} unit="dB" />
        <Slider id="j-duck" label="Baja al hablar" value={m.duckDb} onChange={(n) => set({ duckDb: n })} min={-30} max={0} step={1} unit="dB" hint="0 = la música no baja." />
        <Slider id="j-rel" label="Recuperación" value={m.releaseMs} onChange={(n) => set({ releaseMs: n })} min={50} max={1500} step={50} unit="ms" hint="Qué tan rápido vuelve la música." />
        <Slider id="j-voice" label="Nivel de la voz" value={m.voiceGainDb} onChange={(n) => set({ voiceGainDb: n })} min={-12} max={12} step={0.5} unit="dB" />
        <Slider id="j-tail" label="Cola de música" value={m.tailSec} onChange={(n) => set({ tailSec: n })} min={0} max={10} step={0.5} unit="s" />
        <Slider id="j-fi" label="Fundido de entrada" value={m.bedFadeInSec} onChange={(n) => set({ bedFadeInSec: n })} min={0} max={4} step={0.1} unit="s" />
        <Slider id="j-fo" label="Fundido de salida" value={m.bedFadeOutSec} onChange={(n) => set({ bedFadeOutSec: n })} min={0} max={6} step={0.1} unit="s" />
        <Slider id="j-lufs" label="Sonoridad final" value={m.targetLufs} onChange={(n) => set({ targetLufs: n })} min={-24} max={-9} step={0.5} unit="LUFS" hint="Techo de pico −1 dBFS." />
      </fieldset>

      {pending && (
        <p className="mono muted" role="status">
          Calculando…
        </p>
      )}
      {!voice || !bed ? (
        <p className="mono muted border-t border-line pt-3" role="status">
          Elige la locución y la cama musical para ver la mezcla.
        </p>
      ) : (
        <ResultPanel pcm={out?.pcm ?? null} stats={out?.stats ?? null} notes={out?.notes ?? []} source="jingle" defaultName={`Jingle ${voice.name}`.slice(0, 60)} blockedReason={rights ? null : "Marca que tienes derechos sobre la música para poder guardar."} onSaved={() => setSaves((n) => n + 1)} />
      )}

      <CreationsList key={saves} source="jingle" />
    </div>
  );
}
