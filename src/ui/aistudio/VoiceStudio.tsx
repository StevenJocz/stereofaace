"use client";

import { useCallback, useMemo, useState } from "react";
import type { BrandView } from "@/modules/aistudio/brands";
import { PROVIDERS } from "@/modules/aistudio/providers";
import { suggestFromPrompt } from "@/modules/aistudio/style";
import { ApproveBar } from "./ApproveBar";
import { StyleReference, type StyleRefView } from "./StyleReference";
import { VoicePicker } from "./VoicePicker";
import { AudioClip } from "./AudioClip";
import { api, fmtBytes, fmtDuration, STATUS_LABEL, type JobView, type StudioStatus, type VoiceView } from "./api";
import { usePolling } from "./usePolling";

const LANGS: { id: string; label: string }[] = [
  { id: "es-CO", label: "Español · Colombia" },
  { id: "es-419", label: "Español · Latinoamérica" },
  { id: "es-MX", label: "Español · México" },
  { id: "es-AR", label: "Español · Argentina" },
  { id: "es-ES", label: "Español · España" },
  { id: "en-US", label: "English · US" },
];

const DEFAULT_TEXT = "Siente la frecuencia. Vive la música. ¡Esto es StereoFace Radio!";

export function NodeBanner({ status }: { status: StudioStatus | null }) {
  if (!status) return <p className="mono muted" role="status">Comprobando el nodo…</p>;
  const node = status.nodes.find((n) => n.online);
  if (!node) {
    return (
      <p role="status" className="panel mono flex flex-wrap items-center gap-x-3 gap-y-1 border-l-4 border-[#ffb020] p-3">
        <span className="text-[#ffb020]">Nodo desconectado</span>
        <span className="muted">Los trabajos quedan en cola y se generan cuando el PC con GPU se conecte.</span>
        {status.queue.queued > 0 && <span>{status.queue.queued} en cola</span>}
      </p>
    );
  }
  const s = node.status;
  return (
    <p role="status" className="panel mono flex flex-wrap items-center gap-x-4 gap-y-1 border-l-4 border-accent p-3">
      <span className="text-accent-ink">Nodo conectado · {node.name}</span>
      {s?.gpu && (
        <span className="muted">
          {s.gpu.name} · VRAM libre {(s.gpu.vramFreeMb / 1024).toFixed(1)} / {(s.gpu.vramTotalMb / 1024).toFixed(1)} GB
          {s.gpu.tempC != null && ` · ${Math.round(s.gpu.tempC)} °C`}
        </span>
      )}
      {s?.loadedProvider && <span className="muted">Modelo cargado: {s.loadedProvider}</span>}
      <span className="muted">
        {status.queue.running} generando · {status.queue.queued} en cola
      </span>
    </p>
  );
}

function Slider({ id, label, value, min, max, step, onChange, disabled, hint, fmt }: { id: string; label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; disabled?: boolean; hint?: string; fmt?: (v: number) => string }) {
  return (
    <div className={disabled ? "opacity-50" : ""}>
      <div className="flex items-baseline justify-between">
        <label htmlFor={id} className="mono muted">
          {label}
        </label>
        <output htmlFor={id} className="mono tabular-nums">
          {fmt ? fmt(value) : value}
        </output>
      </div>
      <input id={id} type="range" className="w-full accent-[var(--accent)]" min={min} max={max} step={step} value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))} />
      {hint && <p className="mono muted mt-0.5 text-[0.72rem]">{hint}</p>}
    </div>
  );
}

function JobCard({ job, voices, exportInfo, onCancel, onReuse, onChanged }: { job: JobView; voices: Map<string, VoiceView>; exportInfo: StudioStatus["export"] | undefined; onCancel: (id: string) => void; onReuse: (job: JobView) => void; onChanged: () => Promise<void> }) {
  const p = job.params as { text?: string; voiceId?: string; speed?: number; variations?: number; stylePrompt?: string };
  const voice = p.voiceId ? voices.get(p.voiceId) : undefined;
  const active = job.status === "queued" || job.status === "running";
  const wavs = job.assets.filter((a) => a.format === "wav");
  const mp3 = (variant: number) => job.assets.find((a) => a.format === "mp3" && a.variant === variant);
  const m = job.metrics as { rtf?: number; vramPeakMb?: number; genSeconds?: number; model?: string; device?: string } | null;
  const tone = job.status === "failed" ? "text-[#ff8a8a]" : job.status === "succeeded" ? "text-accent-ink" : job.status === "cancelled" ? "muted" : "";
  return (
    <li className="panel p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="mono muted">
            {voice?.name ?? "Voz"} · {job.provider} · {new Date(job.createdAt).toLocaleString("es-CO")}
          </p>
          <p className="mt-1 line-clamp-2 max-w-[60ch]">{p.text}</p>
          {p.stylePrompt && <p className="mono muted mt-1 line-clamp-2 max-w-[60ch] text-[0.74rem]">Estilo pedido: {p.stylePrompt}</p>}
        </div>
        <div className="flex items-center gap-2">
          <span className={`mono ${tone}`}>{STATUS_LABEL[job.status] ?? job.status}</span>
          {active && (
            <button type="button" className="btn" onClick={() => onCancel(job.id)} disabled={job.cancelRequested}>
              {job.cancelRequested ? "Cancelando…" : "Cancelar"}
            </button>
          )}
          {!active && (
            <button type="button" className="btn" onClick={() => onReuse(job)}>
              Reutilizar
            </button>
          )}
        </div>
      </div>

      {active && (
        <div className="mt-3">
          <div className="h-1.5 w-full overflow-hidden bg-[var(--panel-2)]" role="progressbar" aria-label="Progreso de la generación" aria-valuemin={0} aria-valuemax={100} aria-valuenow={job.progress}>
            <div className="h-full bg-[var(--accent)] transition-[width] duration-500" style={{ width: `${job.status === "queued" ? 4 : Math.max(job.progress, 4)}%` }} />
          </div>
          <p className="mono muted mt-1" aria-live="polite">
            {job.progressMessage || (job.status === "queued" ? "Esperando al nodo" : "Trabajando")}
            {job.attempts > 1 && ` · intento ${job.attempts}/${job.maxAttempts}`}
          </p>
        </div>
      )}

      {job.status === "failed" && (
        <p role="alert" className="mono mt-3 text-[#ff8a8a]">
          {job.error}
        </p>
      )}

      {wavs.length > 0 && (
        <ul className="mt-4 grid gap-4">
          {wavs.map((a) => {
            const small = mp3(a.variant);
            return (
              <li key={a.id} className="grid gap-2">
                <AudioClip src={`/api/ai-studio/assets/${a.id}`} title={`versión ${a.variant + 1}`} />
                <p className="mono muted flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span>Versión {a.variant + 1}</span>
                  <span>
                    {a.sampleRate && `${(a.sampleRate / 1000).toFixed(a.sampleRate % 1000 ? 1 : 0)} kHz`} · {a.bitDepth} bit · {a.channels === 2 ? "estéreo" : "mono"} · {fmtDuration(a.durationSec)}
                  </span>
                  {a.lufs != null && <span>{a.lufs.toFixed(1)} LUFS</span>}
                  {a.truePeakDb != null && <span>pico {a.truePeakDb.toFixed(1)} dBTP</span>}
                  {a.seed != null && <span>semilla {a.seed}</span>}
                  <a className="text-accent-ink underline" href={`/api/ai-studio/assets/${a.id}?download=1`}>
                    WAV · {fmtBytes(a.bytes)}
                  </a>
                  {small && (
                    <a className="text-accent-ink underline" href={`/api/ai-studio/assets/${small.id}?download=1`}>
                      MP3 · {fmtBytes(small.bytes)}
                    </a>
                  )}
                </p>
                <ApproveBar files={job.assets.filter((x) => x.variant === a.variant)} exportInfo={exportInfo} onDone={onChanged} />
              </li>
            );
          })}
        </ul>
      )}

      {job.status === "succeeded" && m && (
        <p className="mono muted mt-3 border-t border-line pt-2">
          {m.model && <>Modelo {m.model} · </>}
          {m.genSeconds != null && <>{m.genSeconds.toFixed(1)} s de cómputo · </>}
          {m.rtf != null && <>RTF {m.rtf.toFixed(2)} · </>}
          {m.vramPeakMb != null && <>VRAM pico {(m.vramPeakMb / 1024).toFixed(2)} GB · </>}
          {m.device}
        </p>
      )}
    </li>
  );
}

export function VoiceStudio({ initialVoices, brands = [], initialBrandId }: { initialVoices: VoiceView[]; brands?: BrandView[]; initialBrandId?: string }) {
  const initBrand = brands.find((b) => b.id === initialBrandId);
  const [brandId, setBrandId] = useState(initBrand?.id ?? "");
  const [voices, setVoices] = useState(initialVoices);
  const [jobs, setJobs] = useState<JobView[]>([]);
  const [status, setStatus] = useState<StudioStatus | null>(null);
  const [text, setText] = useState(initBrand?.sampleText || DEFAULT_TEXT);
  const [voiceId, setVoiceId] = useState(initBrand?.voiceId ?? initialVoices.find((v) => v.provider === "chatterbox" && v.source === "reference")?.id ?? initialVoices.find((v) => v.provider === "kokoro" && v.gender === "male")?.id ?? initialVoices[0]?.id ?? "");
  const [language, setLanguage] = useState(initBrand?.language ?? "es-CO");
  const [speed, setSpeed] = useState(initBrand?.speed ?? 1);
  const [exaggeration, setExaggeration] = useState(0.5);
  const [cfgWeight, setCfgWeight] = useState(0.5);
  const [variations, setVariations] = useState(1);
  const [seed, setSeed] = useState("");
  const [lufs, setLufs] = useState(initBrand?.targetLufs ?? -16);
  const [stylePrompt, setStylePrompt] = useState(initBrand?.stylePrompt ?? "");
  const [styleNotes, setStyleNotes] = useState<string[]>([]);
  const [refs, setRefs] = useState<StyleRefView[]>([]);
  const [styleRefId, setStyleRefId] = useState("");
  const [matchLoudness, setMatchLoudness] = useState(true);
  const [matchDuration, setMatchDuration] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const voice = voices.find((v) => v.id === voiceId);
  const caps = PROVIDERS.find((p) => p.id === voice?.provider)?.controls;
  const voiceMap = useMemo(() => new Map(voices.map((v) => [v.id, v])), [voices]);
  const providerState = status?.providers.find((p) => p.id === voice?.provider);

  const refresh = useCallback(async () => {
    const [s, j] = await Promise.all([api<{ status: StudioStatus }>("/api/ai-studio/status"), api<{ jobs: JobView[] }>("/api/ai-studio/jobs?kind=tts")]);
    setStatus(s.status);
    setJobs(j.jobs);
  }, []);
  usePolling(refresh, 2500);
  const loadRefs = useCallback(async () => {
    const r = await api<{ references: StyleRefView[] }>("/api/ai-studio/style-refs");
    setRefs(r.references);
  }, []);
  usePolling(loadRefs, 30000);

  function applyBrand(id: string) {
    setBrandId(id);
    const b = brands.find((x) => x.id === id);
    if (!b) return;
    if (b.voiceId && voices.some((v) => v.id === b.voiceId)) setVoiceId(b.voiceId);
    setLanguage(b.language);
    setSpeed(b.speed);
    setLufs(b.targetLufs);
    setStylePrompt(b.stylePrompt);
    if (b.sampleText) setText(b.sampleText);
  }

  function applyStyle() {
    const s = suggestFromPrompt(stylePrompt);
    if (s.speed != null) setSpeed(s.speed);
    if (s.exaggeration != null) setExaggeration(s.exaggeration);
    if (s.cfgWeight != null) setCfgWeight(s.cfgWeight);
    if (s.gender && voice?.gender !== s.gender) {
      const match = ordered.find((v) => v.gender === s.gender);
      if (match) setVoiceId(match.id);
    }
    setStyleNotes(s.notes);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body: Record<string, unknown> = { text, voiceId, language, speed, variations, targetLufs: lufs };
      if (stylePrompt.trim()) body.stylePrompt = stylePrompt.trim();
      if (styleRefId) Object.assign(body, { styleRefAssetId: styleRefId, matchLoudness, matchDuration });
      if (caps?.exaggeration) body.exaggeration = exaggeration;
      if (caps?.cfgWeight) body.cfgWeight = cfgWeight;
      if (seed.trim() !== "" && caps?.seed) body.seed = Number(seed);
      await api("/api/ai-studio/jobs", { method: "POST", body: JSON.stringify(body) });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo crear el trabajo.");
    } finally {
      setBusy(false);
    }
  }

  async function cancel(id: string) {
    try {
      await api(`/api/ai-studio/jobs/${id}/cancel`, { method: "POST" });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cancelar.");
    }
  }

  function reuse(job: JobView) {
    const p = job.params as { text?: string; voiceId?: string; language?: string; speed?: number; exaggeration?: number; cfgWeight?: number; variations?: number; targetLufs?: number | null; stylePrompt?: string };
    if (p.text) setText(p.text);
    setStylePrompt(p.stylePrompt ?? "");
    if (p.voiceId) setVoiceId(p.voiceId);
    if (p.language) setLanguage(p.language);
    if (p.speed) setSpeed(p.speed);
    if (p.exaggeration != null) setExaggeration(p.exaggeration);
    if (p.cfgWeight != null) setCfgWeight(p.cfgWeight);
    if (p.variations) setVariations(p.variations);
    if (p.targetLufs != null) setLufs(p.targetLufs);
    // La semilla de la primera versión permite repetir exactamente la misma locución.
    const first = job.assets.find((a) => a.format === "wav");
    setSeed(first?.seed != null ? String(first.seed) : "");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function toggleFavorite(v: VoiceView) {
    setVoices((all) => all.map((x) => (x.id === v.id ? { ...x, favorite: !v.favorite } : x)));
    try {
      await api(`/api/ai-studio/voices/${v.id}`, { method: "PATCH", body: JSON.stringify({ favorite: !v.favorite }) });
    } catch {
      setVoices((all) => all.map((x) => (x.id === v.id ? { ...x, favorite: v.favorite } : x)));
    }
  }

  const ordered = [...voices].sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name));
  const unavailable = status && voice && providerState && !providerState.available;

  return (
    <div className="grid gap-6">
      <NodeBanner status={status} />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <form onSubmit={submit} className="panel grid content-start gap-4 p-4" aria-labelledby="composer-title">
          <h2 id="composer-title" className="display t-l !text-[1.3rem]">
            Locución
          </h2>
          {brands.length > 0 && (
            <div>
              <label htmlFor="vs-brand" className="mono muted mb-1 block">
                Marca (opcional)
              </label>
              <select id="vs-brand" className="input w-full" value={brandId} onChange={(e) => applyBrand(e.target.value)}>
                <option value="">Sin marca</option>
                {brands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              <p className="mono muted mt-0.5 text-[0.72rem]">Rellena voz, idioma, velocidad, estilo y sonoridad; puedes retocarlos después.</p>
            </div>
          )}
          <div>
            <label htmlFor="vs-text" className="mono muted mb-1 block">
              Texto exacto
            </label>
            <textarea id="vs-text" className="input" rows={5} value={text} onChange={(e) => setText(e.target.value)} maxLength={1500} required aria-describedby="vs-count" />
            <p id="vs-count" className="mono muted mt-1 text-right tabular-nums">
              {text.length} / 1500
            </p>
          </div>

          <div>
            <label htmlFor="vs-style" className="mono muted mb-1 block">
              Cómo quiero la voz (opcional)
            </label>
            <textarea id="vs-style" className="input" rows={3} maxLength={500} value={stylePrompt} onChange={(e) => setStylePrompt(e.target.value)} placeholder="Ej.: voz de hombre grave y cálida, enérgica, estilo locutor de radio, ritmo ágil" aria-describedby="vs-style-hint" />
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <button type="button" className="btn" onClick={applyStyle} disabled={stylePrompt.trim() === ""}>
                Aplicar sugerencias
              </button>
              <span id="vs-style-hint" className="mono muted text-[0.72rem]">
                {caps?.instructions ? "Con esta voz (Voicebox) el texto también se envía como instrucción de estilo." : "Ajusta velocidad, expresividad y género. El timbre y el acento los define la voz elegida."}
              </span>
            </div>
            {styleNotes.length > 0 && (
              <ul role="status" className="mono muted mt-2 grid gap-1 text-[0.74rem]">
                {styleNotes.map((n) => (
                  <li key={n}>• {n}</li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <span className="mono muted mb-1 block">Voz</span>
            <VoicePicker voices={ordered} value={voiceId} onChange={setVoiceId} onFavorite={toggleFavorite} />
            {voice && <p className="mono muted mt-1 text-[0.78rem]">{voice.description || voice.accent}</p>}
          </div>

          <div>
            <label htmlFor="vs-lang" className="mono muted mb-1 block">
              Idioma y acento
            </label>
            <select id="vs-lang" className="input w-full" value={language} onChange={(e) => setLanguage(e.target.value)}>
              {LANGS.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>
            <p className="mono muted mt-1 text-[0.72rem]">El acento real depende de la voz: con una muestra de referencia el modelo imita su acento.</p>
          </div>

          <Slider id="vs-speed" label="Velocidad" value={speed} min={0.6} max={1.5} step={0.05} onChange={setSpeed} fmt={(v) => `${v.toFixed(2)}×`} disabled={caps ? !caps.speed : false} />
          <Slider id="vs-exag" label="Expresividad" value={exaggeration} min={0} max={1.5} step={0.05} onChange={setExaggeration} disabled={!caps?.exaggeration} hint={caps?.exaggeration ? "Más alto = más emoción y dramatismo." : "Esta voz no admite control de emoción."} />
          <Slider id="vs-cfg" label="Fidelidad a la voz / ritmo" value={cfgWeight} min={0} max={1} step={0.05} onChange={setCfgWeight} disabled={!caps?.cfgWeight} hint={caps?.cfgWeight ? "Más bajo = ritmo más pausado y natural." : undefined} />

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="vs-var" className="mono muted mb-1 block">
                Versiones
              </label>
              <select id="vs-var" className="input w-full" value={variations} onChange={(e) => setVariations(Number(e.target.value))}>
                {[1, 2, 3, 4].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="vs-seed" className="mono muted mb-1 block">
                Semilla (opcional)
              </label>
              <input id="vs-seed" className="input w-full" inputMode="numeric" pattern="[0-9]*" value={seed} onChange={(e) => setSeed(e.target.value.replace(/\D/g, "").slice(0, 10))} disabled={!caps?.seed} placeholder="Aleatoria" />
            </div>
          </div>
          <StyleReference refs={refs} value={styleRefId} onChange={setStyleRefId} matchLoudness={matchLoudness} onMatchLoudness={setMatchLoudness} matchDuration={matchDuration} onMatchDuration={setMatchDuration} reload={loadRefs} />
          <Slider id="vs-lufs" label="Nivel de salida" value={lufs} min={-24} max={-12} step={0.5} onChange={setLufs} fmt={(v) => `${v.toFixed(1)} LUFS`} hint="−16 LUFS es el estándar de podcast/voz; el pico se limita a −1 dBTP." />

          {unavailable && (
            <p role="status" className="mono text-[#ffb020]">
              {PROVIDERS.find((p) => p.id === voice.provider)?.name}: {providerState.reason ?? "no disponible en el nodo"}. El trabajo quedará en cola.
            </p>
          )}
          {error && (
            <p role="alert" className="mono text-[#ff8a8a]">
              {error}
            </p>
          )}
          <button type="submit" className="btn btn-accent justify-self-start" disabled={busy || !voiceId || text.trim() === ""}>
            {busy ? "Enviando…" : "Generar locución"}
          </button>
        </form>

        <section aria-labelledby="hist-title" className="grid content-start gap-3">
          <h2 id="hist-title" className="display t-l !text-[1.3rem]">
            Historial
          </h2>
          {jobs.length === 0 ? (
            <p className="panel mono muted p-6">Todavía no hay generaciones. Escribe un texto, elige una voz y pulsa «Generar locución».</p>
          ) : (
            <ul className="grid gap-3">
              {jobs.map((j) => (
                <JobCard key={j.id} job={j} voices={voiceMap} exportInfo={status?.export} onCancel={cancel} onReuse={reuse} onChanged={refresh} />
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
