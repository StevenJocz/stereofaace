"use client";

import Link from "next/link";
import { useState } from "react";
import type { BrandView } from "@/modules/aistudio/brands";
import { api, type VoiceView } from "./api";

const LANGS = [
  ["es-CO", "Español (Colombia)"],
  ["es-MX", "Español (México)"],
  ["es-AR", "Español (Argentina)"],
  ["es-ES", "Español (España)"],
  ["es-419", "Español (Latinoamérica)"],
  ["en-US", "Inglés (EE. UU.)"],
] as const;

type Draft = { name: string; slogan: string; guide: string; voiceId: string; language: string; stylePrompt: string; speed: number; targetLufs: number; sampleText: string };
const EMPTY: Draft = { name: "", slogan: "", guide: "", voiceId: "", language: "es-CO", stylePrompt: "", speed: 1, targetLufs: -16, sampleText: "" };
const toDraft = (b: BrandView): Draft => ({ name: b.name, slogan: b.slogan, guide: b.guide, voiceId: b.voiceId ?? "", language: b.language, stylePrompt: b.stylePrompt, speed: b.speed, targetLufs: b.targetLufs, sampleText: b.sampleText });

/** Perfiles de marca: guardan cómo suena una emisora o cliente para aplicarlo en Voice Studio con un clic. */
export function BrandStudio({ initialBrands, voices, canWrite }: { initialBrands: BrandView[]; voices: VoiceView[]; canWrite: boolean }) {
  const [brands, setBrands] = useState(initialBrands);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [d, setD] = useState<Draft>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));
  const voiceName = (id: string | null) => voices.find((v) => v.id === id)?.name;

  async function reload() {
    setBrands((await api<{ brands: BrandView[] }>("/api/ai-studio/brands")).brands);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = JSON.stringify({ ...d, voiceId: d.voiceId || null });
      if (editing === "new") await api("/api/ai-studio/brands", { method: "POST", body });
      else await api(`/api/ai-studio/brands/${editing}`, { method: "PATCH", body });
      await reload();
      setEditing(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(b: BrandView) {
    if (!window.confirm(`¿Borrar la marca «${b.name}»? Los audios ya generados no cambian.`)) return;
    try {
      await api(`/api/ai-studio/brands/${b.id}`, { method: "DELETE" });
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo borrar.");
    }
  }

  return (
    <div className="grid gap-6">
      {canWrite && editing === null && (
        <div>
          <button type="button" className="btn btn-accent" onClick={() => { setD(EMPTY); setError(null); setEditing("new"); }}>
            Nueva marca
          </button>
        </div>
      )}

      {editing !== null && (
        <form onSubmit={save} className="panel grid max-w-3xl gap-4 p-4" aria-labelledby="brand-form">
          <h2 id="brand-form" className="display text-[1.2rem]">
            {editing === "new" ? "Nueva marca" : "Editar marca"}
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="b-name" className="mono muted block">Nombre</label>
              <input id="b-name" className="input w-full" required minLength={2} maxLength={60} value={d.name} onChange={(e) => set({ name: e.target.value })} />
            </div>
            <div>
              <label htmlFor="b-slogan" className="mono muted block">Frase de la marca</label>
              <input id="b-slogan" className="input w-full" maxLength={160} value={d.slogan} onChange={(e) => set({ slogan: e.target.value })} placeholder="Siente la frecuencia" />
            </div>
          </div>
          <div>
            <label htmlFor="b-guide" className="mono muted block">Guía de tono</label>
            <textarea id="b-guide" className="input w-full" rows={3} maxLength={1500} value={d.guide} onChange={(e) => set({ guide: e.target.value })} placeholder="Cómo habla la marca y qué evitar (es una nota para el equipo: no controla al modelo)." />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="b-voice" className="mono muted block">Voz</label>
              <select id="b-voice" className="input w-full" value={d.voiceId} onChange={(e) => set({ voiceId: e.target.value })}>
                <option value="">Sin voz fija</option>
                {voices.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} · {v.provider}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="b-lang" className="mono muted block">Idioma</label>
              <select id="b-lang" className="input w-full" value={d.language} onChange={(e) => set({ language: e.target.value })}>
                {LANGS.map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="b-speed" className="mono muted flex justify-between"><span>Velocidad</span><output htmlFor="b-speed" className="tabular-nums">{d.speed.toFixed(2)}×</output></label>
              <input id="b-speed" type="range" className="w-full accent-[var(--accent)]" min={0.6} max={1.5} step={0.05} value={d.speed} onChange={(e) => set({ speed: Number(e.target.value) })} />
            </div>
            <div>
              <label htmlFor="b-lufs" className="mono muted flex justify-between"><span>Sonoridad</span><output htmlFor="b-lufs" className="tabular-nums">{d.targetLufs} LUFS</output></label>
              <input id="b-lufs" type="range" className="w-full accent-[var(--accent)]" min={-24} max={-9} step={0.5} value={d.targetLufs} onChange={(e) => set({ targetLufs: Number(e.target.value) })} />
            </div>
          </div>
          <div>
            <label htmlFor="b-style" className="mono muted block">Cómo quiero la voz</label>
            <textarea id="b-style" className="input w-full" rows={2} maxLength={500} value={d.stylePrompt} onChange={(e) => set({ stylePrompt: e.target.value })} placeholder="Ej.: voz cálida y enérgica, estilo locutor de radio" />
          </div>
          <div>
            <label htmlFor="b-sample" className="mono muted block">Frase de ejemplo</label>
            <textarea id="b-sample" className="input w-full" rows={2} maxLength={1500} value={d.sampleText} onChange={(e) => set({ sampleText: e.target.value })} placeholder="Se carga en Voice Studio al elegir la marca." />
          </div>
          {error && <p role="alert" className="mono text-[#ff8a8a]">{error}</p>}
          <div className="flex gap-2">
            <button type="submit" className="btn btn-accent" disabled={busy}>{busy ? "Guardando…" : "Guardar marca"}</button>
            <button type="button" className="btn" onClick={() => setEditing(null)}>Cancelar</button>
          </div>
        </form>
      )}

      {error && editing === null && <p role="alert" className="mono text-[#ff8a8a]">{error}</p>}
      {brands.length === 0 && editing === null && <p className="mono muted">Aún no hay marcas. Crea la de la emisora para dejar su voz y nivel listos.</p>}
      <ul className="grid max-w-3xl gap-3">
        {brands.map((b) => (
          <li key={b.id} className="panel grid gap-2 p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="display text-[1.15rem]">{b.name}</p>
              <div className="flex gap-2">
                <Link className="btn" href={`/admin/ai-studio/voz?marca=${b.id}`}>Usar en Voice Studio</Link>
                {canWrite && (
                  <>
                    <button type="button" className="btn" onClick={() => { setD(toDraft(b)); setError(null); setEditing(b.id); }}>Editar</button>
                    <button type="button" className="btn" onClick={() => remove(b)}>Borrar</button>
                  </>
                )}
              </div>
            </div>
            {b.slogan && <p>«{b.slogan}»</p>}
            <p className="mono muted">
              {voiceName(b.voiceId) ?? "Sin voz fija"} · {b.language} · {b.speed.toFixed(2)}× · {b.targetLufs} LUFS
            </p>
            {b.stylePrompt && <p className="mono muted text-[0.78rem]">Estilo: {b.stylePrompt}</p>}
            {b.guide && <p className="muted whitespace-pre-line text-[0.88rem]">{b.guide}</p>}
          </li>
        ))}
      </ul>
    </div>
  );
}
