"use client";

import { useState } from "react";
import { api, type VoiceView } from "./api";

const GENDER: Record<string, string> = { male: "Masculina", female: "Femenina", neutral: "Neutra" };

export function VoiceLibrary({ initial }: { initial: VoiceView[] }) {
  const [voices, setVoices] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function reload() {
    setVoices((await api<{ voices: VoiceView[] }>("/api/ai-studio/voices")).voices);
  }

  async function add(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    data.set("consentConfirmed", data.get("consentConfirmed") === "on" ? "true" : "false");
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await api("/api/ai-studio/voices", { method: "POST", body: data });
      form.reset();
      setOk("Voz guardada con su consentimiento. Ya puedes usarla en Voice Studio.");
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar la voz.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(v: VoiceView) {
    if (!window.confirm(`Eliminar «${v.name}» para siempre? Se borran la muestra de audio y el registro de consentimiento. No se puede deshacer.`)) return;
    try {
      await api(`/api/ai-studio/voices/${v.id}`, { method: "DELETE" });
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo eliminar.");
    }
  }

  async function favorite(v: VoiceView) {
    await api(`/api/ai-studio/voices/${v.id}`, { method: "PATCH", body: JSON.stringify({ favorite: !v.favorite }) });
    await reload();
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
      <section aria-labelledby="lib-title">
        <h2 id="lib-title" className="display t-l !text-[1.3rem]">
          Biblioteca
        </h2>
        <ul className="mt-3 grid gap-2">
          {voices.map((v) => (
            <li key={v.id} className="panel flex flex-wrap items-center justify-between gap-3 p-3">
              <div className="min-w-0">
                <p>
                  {v.favorite && <span aria-label="Favorita">★ </span>}
                  {v.name} <span className="mono muted">· {GENDER[v.gender] ?? v.gender} · {v.language}</span>
                </p>
                <p className="mono muted text-[0.78rem]">
                  {v.source === "reference" ? `Muestra · consentimiento de ${v.consentHolder}` : "Integrada"} · {v.provider}
                  {v.accent && ` · ${v.accent}`}
                </p>
                {v.description && <p className="muted mt-1 max-w-[60ch] text-[0.85rem]">{v.description}</p>}
              </div>
              <div className="flex gap-2">
                <button type="button" className="btn" onClick={() => favorite(v)} aria-pressed={v.favorite}>
                  {v.favorite ? "Quitar ★" : "Favorita ☆"}
                </button>
                {v.source === "reference" && (
                  <button type="button" className="btn" onClick={() => remove(v)}>
                    Eliminar
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <form onSubmit={add} className="panel grid content-start gap-3 p-4" aria-labelledby="ref-title">
        <h2 id="ref-title" className="display t-l !text-[1.3rem]">
          Nueva voz desde una muestra
        </h2>
        <p className="muted text-[0.85rem]">
          Sube de 6 a 30 segundos de la voz, limpia y sin música. Solo voces propias o con autorización de su dueño: queda registrado quién autorizó y cuándo.
        </p>
        <div>
          <label htmlFor="rv-name" className="mono muted mb-1 block">Nombre de la voz *</label>
          <input id="rv-name" name="name" className="input w-full" required minLength={2} maxLength={60} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="rv-gender" className="mono muted mb-1 block">Género</label>
            <select id="rv-gender" name="gender" className="input w-full" defaultValue="male">
              <option value="male">Masculina</option>
              <option value="female">Femenina</option>
              <option value="neutral">Neutra</option>
            </select>
          </div>
          <div>
            <label htmlFor="rv-lang" className="mono muted mb-1 block">Idioma</label>
            <select id="rv-lang" name="language" className="input w-full" defaultValue="es-CO">
              <option value="es-CO">Español · Colombia</option>
              <option value="es-419">Español · Latinoamérica</option>
              <option value="es-MX">Español · México</option>
              <option value="es-AR">Español · Argentina</option>
              <option value="es-ES">Español · España</option>
              <option value="en-US">English · US</option>
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="rv-accent" className="mono muted mb-1 block">Acento (opcional)</label>
          <input id="rv-accent" name="accent" className="input w-full" maxLength={60} placeholder="Bogotano, paisa, costeño…" />
        </div>
        <div>
          <label htmlFor="rv-sample" className="mono muted mb-1 block">Muestra de audio *</label>
          <input id="rv-sample" name="sample" type="file" accept="audio/wav,audio/mpeg,audio/mp4,audio/ogg,audio/flac" className="input w-full" required />
        </div>
        <fieldset className="grid gap-2 border border-line p-3">
          <legend className="mono muted px-1">Consentimiento</legend>
          <div>
            <label htmlFor="rv-holder" className="mono muted mb-1 block">Propietario de la voz *</label>
            <input id="rv-holder" name="consentHolder" className="input w-full" required minLength={3} maxLength={120} />
          </div>
          <div>
            <label htmlFor="rv-stmt" className="mono muted mb-1 block">¿Cómo autorizó el uso? *</label>
            <textarea id="rv-stmt" name="consentStatement" className="input w-full" rows={3} required minLength={20} maxLength={500} placeholder="Ej.: autorización escrita firmada el 1/12/2026 para uso en StereoFace Radio." />
          </div>
          <label className="mono flex items-start gap-2">
            <input type="checkbox" name="consentConfirmed" required className="mt-1" />
            <span>Confirmo que el propietario de la voz autorizó su uso para StereoFace y que conservo la evidencia.</span>
          </label>
        </fieldset>
        {error && <p role="alert" className="mono text-[#ff8a8a]">{error}</p>}
        {ok && <p role="status" className="mono text-accent-ink">{ok}</p>}
        <button type="submit" className="btn btn-accent justify-self-start" disabled={busy}>
          {busy ? "Guardando…" : "Guardar voz"}
        </button>
      </form>
    </div>
  );
}
