"use client";

import { useState } from "react";
import { api, type StudioStatus } from "./api";
import type { AssetView } from "@/modules/aistudio/jobs";

const CATEGORIES: { id: string; label: string }[] = [
  { id: "jingle", label: "Jingle" },
  { id: "comercial", label: "Comercial" },
  { id: "locucion", label: "Locución" },
  { id: "otro", label: "Otro" },
];

/** Aprobar una versión: la marca y, si hay destino configurado, la envía de inmediato a su carpeta (WAV + MP3). */
export function ApproveBar({ files, exportInfo, onDone }: { files: AssetView[]; exportInfo: StudioStatus["export"] | undefined; onDone: () => Promise<void> }) {
  const [category, setCategory] = useState(files[0]?.category ?? "jingle");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const approved = files.some((f) => f.approved);
  const failed = files.filter((f) => f.exportStatus === "failed");
  const sent = files.filter((f) => f.exportStatus === "done");
  const driver = exportInfo?.driver ?? "off";
  const problem = exportInfo?.problem;

  async function approve() {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/ai-studio/assets/${files[0]!.id}/approve`, { method: "POST", body: JSON.stringify({ category, name }) });
      await onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo aprobar.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-2 border-t border-line pt-3">
      {!approved || failed.length > 0 ? (
        <div className="flex flex-wrap items-end gap-2">
          {!approved && (
            <>
              <div>
                <label className="mono muted block text-[0.72rem]" htmlFor={`cat-${files[0]!.id}`}>
                  Tipo
                </label>
                <select id={`cat-${files[0]!.id}`} className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
                  {CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="min-w-0 flex-1">
                <label className="mono muted block text-[0.72rem]" htmlFor={`nm-${files[0]!.id}`}>
                  Nombre del archivo (opcional)
                </label>
                <input id={`nm-${files[0]!.id}`} className="input w-full" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="Spot verano 2026" />
              </div>
            </>
          )}
          <button type="button" className="btn btn-accent" onClick={approve} disabled={busy || (driver !== "off" && !!problem && !approved)}>
            {busy ? "Enviando…" : failed.length > 0 ? "Reintentar envío" : driver === "off" ? "Aprobar" : "Aprobar y enviar"}
          </button>
        </div>
      ) : (
        <p className="mono text-accent-ink">Aprobado · {CATEGORIES.find((c) => c.id === files[0]?.category)?.label ?? "—"}</p>
      )}
      {driver === "off" ? (
        <p className="mono muted text-[0.74rem]">Sin destino configurado: «Aprobar» solo marca el audio. Configura AI_STUDIO_EXPORT_DRIVER=azuracast para enviarlo a la biblioteca de la radio.</p>
      ) : problem ? (
        <p role="alert" className="mono text-[#ff8a8a] text-[0.74rem]">
          Destino mal configurado: {problem}
        </p>
      ) : (
        <p className="mono muted text-[0.74rem]">Destino: {exportInfo?.destination}</p>
      )}
      {sent.length > 0 && failed.length === 0 && <p className="mono text-accent-ink text-[0.74rem]">Enviado: {sent.map((s) => s.exportPath).join(" · ")}</p>}
      {failed.map((f) => (
        <p key={f.id} role="alert" className="mono text-[#ff8a8a] text-[0.74rem]">
          {f.format.toUpperCase()}: {f.exportError}
        </p>
      ))}
      {error && (
        <p role="alert" className="mono text-[#ff8a8a]">
          {error}
        </p>
      )}
    </div>
  );
}
