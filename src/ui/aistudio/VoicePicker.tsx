"use client";

import type { VoiceView } from "./api";

const GENDER: Record<string, string> = { male: "masculina", female: "femenina", neutral: "neutra" };

/** Lista de voces en tarjetas: la elegida se resalta en ámbar y las voces con muestra propia llevan insignia. */
export function VoicePicker({ voices, value, onChange, onFavorite }: { voices: VoiceView[]; value: string; onChange: (id: string) => void; onFavorite: (v: VoiceView) => void }) {
  return (
    <div role="radiogroup" aria-label="Voz" className="grid max-h-64 gap-2 overflow-y-auto pr-1">
      {voices.map((v) => {
        const on = v.id === value;
        return (
          <div key={v.id} className={`flex items-center gap-2 border p-2 transition-colors ${on ? "border-[#ffb020] bg-[rgba(255,176,32,0.08)]" : "border-line hover:border-[#ffb02066]"}`}>
            <button type="button" role="radio" aria-checked={on} onClick={() => onChange(v.id)} className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ffb020]">
              <span className={`display truncate uppercase ${on ? "text-[#ffb020]" : ""}`}>{v.name}</span>
              <span className={`mono border px-1.5 py-0.5 text-[0.62rem] uppercase tracking-wider ${v.source === "reference" ? "border-[#ffb02099] bg-[rgba(255,176,32,0.14)] text-[#ffb020]" : "border-line muted"}`}>
                {v.source === "reference" ? "♛ Voz propia" : "Integrada"}
              </span>
              <span className="mono muted basis-full text-[0.72rem]">
                {GENDER[v.gender] ?? v.gender} · {v.provider}
              </span>
            </button>
            <button type="button" className="mono px-2 text-lg leading-none" onClick={() => onFavorite(v)} aria-pressed={v.favorite} aria-label={v.favorite ? `Quitar ${v.name} de favoritas` : `Guardar ${v.name} como favorita`}>
              {v.favorite ? "★" : "☆"}
            </button>
          </div>
        );
      })}
    </div>
  );
}
