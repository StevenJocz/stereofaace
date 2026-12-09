"use client";

import { useEffect, useMemo, useState } from "react";
import { encodeWav, type Pcm } from "@/modules/aistudio/dsp";
import { api, fmtBytes, fmtDuration } from "./api";
import { AudioClip } from "./AudioClip";
import { encodeMp3 } from "./audioTools";

const MAX_BYTES = 80 * 1024 * 1024;

export type ResultStats = { durationSec: number; lufs: number | null; peakDb: number };

/** Vista previa del resultado (forma de onda real), sus medidas y el guardado en el historial privado. */
export function ResultPanel({ pcm, stats, notes, source, defaultName, blockedReason, onSaved }: { pcm: Pcm | null; stats: ResultStats | null; notes: string[]; source: "jingle" | "editor"; defaultName: string; blockedReason?: string | null; onSaved: () => void }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const url = useMemo(() => (pcm ? URL.createObjectURL(new Blob([encodeWav(pcm, 16) as BlobPart], { type: "audio/wav" })) : null), [pcm]);
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );

  if (!pcm || !stats || !url) {
    return (
      <p className="mono muted border-t border-line pt-3" role="status">
        El resultado aparece aquí en cuanto cargues el audio.
      </p>
    );
  }

  async function save() {
    if (!pcm || !stats) return;
    setBusy(true);
    setError(null);
    try {
      const wav = encodeWav(pcm, 24);
      if (wav.byteLength > MAX_BYTES) throw new Error(`El WAV pesaría ${fmtBytes(wav.byteLength)} y el máximo es 80 MB (unos 4 min en estéreo). Recorta el audio.`);
      const mp3 = encodeMp3(pcm);
      const form = new FormData();
      form.set("wav", new File([wav as BlobPart], "audio.wav", { type: "audio/wav" }));
      form.set("mp3", new File([mp3 as BlobPart], "audio.mp3", { type: "audio/mpeg" }));
      form.set("name", (name.trim() || defaultName).slice(0, 80));
      form.set("source", source);
      if (stats.lufs != null) form.set("lufs", stats.lufs.toFixed(2));
      await api("/api/ai-studio/creations", { method: "POST", body: form });
      setSaved(true);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-3 border-t border-line pt-3">
      <AudioClip src={url} title="resultado" />
      <p className="mono muted flex flex-wrap gap-x-4 gap-y-1">
        <span>{fmtDuration(stats.durationSec)}</span>
        <span>{stats.lufs != null ? `${stats.lufs.toFixed(1)} LUFS` : "LUFS: sin medir (muy corto o en silencio)"}</span>
        <span>pico {Number.isFinite(stats.peakDb) ? `${stats.peakDb.toFixed(1)} dBFS` : "–"}</span>
        <span>{pcm.channels.length === 2 ? "estéreo" : "mono"} · {(pcm.sampleRate / 1000).toFixed(0)} kHz</span>
      </p>
      {notes.map((n) => (
        <p key={n} className="mono text-[#ffb020]" role="status">
          {n}
        </p>
      ))}
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 basis-56">
          <label className="mono muted block text-[0.72rem]" htmlFor={`save-${source}`}>
            Nombre
          </label>
          <input id={`save-${source}`} className="input w-full" value={name} maxLength={80} placeholder={defaultName} onChange={(e) => { setName(e.target.value); setSaved(false); }} />
        </div>
        <button type="button" className="btn btn-accent" onClick={save} disabled={busy || !!blockedReason}>
          {busy ? "Guardando…" : saved ? "Guardar otra copia" : "Guardar en el historial"}
        </button>
      </div>
      {blockedReason && <p className="mono muted text-[0.74rem]">{blockedReason}</p>}
      {saved && (
        <p className="mono text-accent-ink" role="status">
          Guardado. Está más abajo, en «Mis creaciones», para aprobarlo y enviarlo a la radio.
        </p>
      )}
      {error && (
        <p role="alert" className="mono text-[#ff8a8a]">
          {error}
        </p>
      )}
    </div>
  );
}
