"use client";

import { useRef, useState } from "react";
import { api, fmtBytes } from "./api";

export type StyleRefView = { id: string; name: string; format: string; bytes: number; createdAt: string };

/** Jingle de ejemplo (MP3/WAV). El nodo copia su nivel (LUFS) y, si se pide, su duración; no copia su voz ni su música. */
export function StyleReference({ refs, value, onChange, matchLoudness, onMatchLoudness, matchDuration, onMatchDuration, reload }: { refs: StyleRefView[]; value: string; onChange: (id: string) => void; matchLoudness: boolean; onMatchLoudness: (v: boolean) => void; matchDuration: boolean; onMatchDuration: (v: boolean) => void; reload: () => Promise<void> }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [rights, setRights] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload() {
    const file = fileRef.current?.files?.[0];
    if (!file) return setError("Elige un archivo MP3 o WAV.");
    setBusy(true);
    setError(null);
    try {
      const data = new FormData();
      data.set("audio", file);
      data.set("name", name.trim() || file.name.replace(/\.[^.]+$/, ""));
      data.set("rightsConfirmed", rights ? "true" : "false");
      const { reference } = await api<{ reference: StyleRefView }>("/api/ai-studio/style-refs", { method: "POST", body: data });
      if (fileRef.current) fileRef.current.value = "";
      setName("");
      setRights(false);
      await reload();
      onChange(reference.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo subir el audio.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!value) return;
    try {
      await api(`/api/ai-studio/style-refs/${value}`, { method: "DELETE" });
      onChange("");
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo borrar.");
    }
  }

  return (
    <fieldset className="grid gap-2 border border-line p-3">
      <legend className="mono muted px-1">Jingle de referencia (opcional)</legend>
      <div className="flex gap-2">
        <select aria-label="Jingle de referencia" className="input min-w-0 flex-1" value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">Ninguno</option>
          {refs.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name} · {r.format.toUpperCase()} · {fmtBytes(r.bytes)}
            </option>
          ))}
        </select>
        {value && (
          <button type="button" className="btn" onClick={remove}>
            Borrar
          </button>
        )}
      </div>
      {value && (
        <div className="grid gap-1">
          <label className="mono flex items-center gap-2">
            <input type="checkbox" checked={matchLoudness} onChange={(e) => onMatchLoudness(e.target.checked)} /> Igualar el nivel (LUFS) del jingle
          </label>
          <label className="mono flex items-center gap-2">
            <input type="checkbox" checked={matchDuration} onChange={(e) => onMatchDuration(e.target.checked)} /> Ajustar el ritmo a su duración (hasta ±25 %)
          </label>
        </div>
      )}
      <details>
        <summary className="mono cursor-pointer text-accent-ink">Subir un MP3/WAV de ejemplo</summary>
        <div className="mt-2 grid gap-2">
          <input ref={fileRef} type="file" accept="audio/mpeg,audio/wav,.mp3,.wav" className="input" aria-label="Archivo de audio" />
          <input className="input" placeholder="Nombre (p. ej. Jingle estilo emisora)" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} aria-label="Nombre del audio de referencia" />
          <label className="mono flex items-start gap-2 text-[0.78rem]">
            <input type="checkbox" className="mt-1" checked={rights} onChange={(e) => setRights(e.target.checked)} />
            <span>Puedo usar este audio como referencia interna. Solo se usa para medir nivel y duración; no se publica ni se copia su voz.</span>
          </label>
          <button type="button" className="btn justify-self-start" onClick={upload} disabled={busy || !rights}>
            {busy ? "Subiendo…" : "Subir referencia"}
          </button>
        </div>
      </details>
      {error && (
        <p role="alert" className="mono text-[#ff8a8a]">
          {error}
        </p>
      )}
    </fieldset>
  );
}
