"use client";

import { useEffect, useState } from "react";
import type { PublicRequest } from "@/modules/chat/service";
import { postJson, type ChatConfig, type RequestsResponse, type Viewer } from "./chat-client";
import { AsLine, AuthGate } from "./parts";

const POLL_MS = 3500;

/** Pedir canciones al DJ desde el reproductor. El chat con la comunidad vive en las salas (/salas), no aquí. */
export function ChatPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [requests, setRequests] = useState<PublicRequest[]>([]);
  const [config, setConfig] = useState<ChatConfig | null>(null);
  const [viewer, setViewer] = useState<Viewer | null>(null);

  // Sondeo suave solo con el panel abierto.
  useEffect(() => {
    if (!open) return;
    let alive = true;
    const pull = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const q = await fetch("/api/chat/requests", { cache: "no-store" });
        if (!q.ok || !alive) return;
        const d = (await q.json()) as RequestsResponse;
        setRequests(d.requests);
        setConfig(d.config);
        setViewer(d.viewer);
      } catch {
        /* sin red: se reintenta en el siguiente ciclo */
      }
    };
    void pull();
    const t = setInterval(() => void pull(), POLL_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [open]);

  // Esc cierra el panel.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <section id="chat-panel" role="dialog" aria-label="Pedir una canción" className="chat-panel">
      <header className="chat-head">
        <h2 className="mono text-[0.78rem]">Pedir canción</h2>
        <button type="button" className="btn-icon !size-8" onClick={onClose} aria-label="Cerrar los pedidos">
          ✕
        </button>
      </header>
      <RequestsTab config={config} viewer={viewer} requests={requests} onCreated={() => void 0} />
    </section>
  );
}

const STATUS_LABEL = { pending: "Esperando", played: "Sonó", rejected: "—" } as const;

function RequestsTab({ config, viewer, requests, onCreated }: { config: ChatConfig | null; viewer: Viewer | null; requests: PublicRequest[]; onCreated: () => void }) {
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  if (config && !config.requestsEnabled) {
    return <p className="chat-off">Los pedidos de canciones están cerrados por ahora. Se abren cuando hay un DJ en vivo.</p>;
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const r = await postJson<{ duplicate: boolean }>("/api/chat/requests", { title, artist, note });
    setBusy(false);
    if (!r.ok) return setMsg({ ok: false, text: r.error });
    setMsg({ ok: true, text: r.data.duplicate ? "Ese pedido ya está en la lista." : "¡Pedido enviado! El DJ lo verá." });
    setTitle("");
    setArtist("");
    setNote("");
    onCreated();
  };

  return (
    <div className="chat-requests">
      {viewer && !viewer.signedIn ? (
        <AuthGate what="pedir canciones" />
      ) : viewer && viewer.nickname === null ? (
        <p className="mono text-[0.68rem] text-[#ff8a8a]">Tu cuenta está suspendida del chat.</p>
      ) : (
      <form onSubmit={submit} className="grid gap-2">
        <label className="block">
          <span className="mono muted block text-[0.62rem]">Canción *</span>
          <input className="input !py-1.5" value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} placeholder="Título" />
        </label>
        <label className="block">
          <span className="mono muted block text-[0.62rem]">Artista</span>
          <input className="input !py-1.5" value={artist} maxLength={100} onChange={(e) => setArtist(e.target.value)} placeholder="Opcional" />
        </label>
        <label className="block">
          <span className="mono muted flex justify-between text-[0.62rem]">
            <span>Comentario (opcional)</span>
            <span>{note.length}/100</span>
          </span>
          <input className="input !py-1.5" value={note} maxLength={100} onChange={(e) => setNote(e.target.value)} placeholder="Ej.: dedicada a mi novia 💜" />
        </label>
        {msg && (
          <p role={msg.ok ? "status" : "alert"} className={`mono text-[0.68rem] ${msg.ok ? "text-accent-ink" : "text-[#ff8a8a]"}`}>
            {msg.text}
          </p>
        )}
        <button type="submit" className="btn btn-accent w-full" disabled={busy || !title.trim()}>
          Pedir canción
        </button>
        {viewer?.nickname && <AsLine nickname={viewer.nickname} />}
        <p className="mono muted text-[0.6rem]">El DJ decide qué suena. No hay garantía de que se reproduzca.</p>
      </form>
      )}
      <h3 className="mono mt-3 text-[0.66rem] text-accent-ink">Pedidos recientes</h3>
      <ul className="chat-req-list">
        {requests.length === 0 && <li className="mono muted text-[0.7rem]">Todavía no hay pedidos.</li>}
        {requests.map((r) => (
          <li key={r.id} data-mine={r.mine}>
            <span className="min-w-0">
              <span className="block truncate font-bold leading-tight">{r.title}</span>
              <span className="mono muted block truncate text-[0.62rem]">
                {r.artist ? `${r.artist} · ` : ""}
                {r.nickname}
              </span>
              {r.note && <span className="block truncate text-[0.72rem] italic text-muted">“{r.note}”</span>}
            </span>
            <span className={r.status === "played" ? "badge badge-ok" : "badge"}>{STATUS_LABEL[r.status]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
