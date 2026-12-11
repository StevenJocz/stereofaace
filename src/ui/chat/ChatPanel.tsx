"use client";

import { useEffect, useState } from "react";
import type { PublicMessage, PublicRequest } from "@/modules/chat/service";
import { postJson, type ChatConfig, type Me, type RequestsResponse, type Viewer } from "./chat-client";
import { Composer } from "./Composer";
import { MessageList } from "./MessageList";
import { ModBar } from "./MessageMenu";
import { AsLine, AuthGate } from "./parts";
import { useChatStream, type Notice } from "./useChatStream";

const POLL_MS = 3500;

export type ChatTabId = "chat" | "requests";
type Tab = ChatTabId;

/** Chat público de StereoFace Radio y pedidos de canciones. Solo consulta al servidor mientras está abierto. */
export function ChatPanel({ open, onClose, tab: controlledTab, onTabChange }: { open: boolean; onClose: () => void; tab?: ChatTabId; onTabChange?: (tab: ChatTabId) => void }) {
  const [ownTab, setOwnTab] = useState<Tab>("chat");
  // La pestaña puede venir de fuera (los botones «Chat en vivo» y «Pedir canción» del reproductor) o llevarse dentro.
  const tab = controlledTab ?? ownTab;
  const setTab = (t: Tab) => {
    setOwnTab(t);
    onTabChange?.(t);
  };
  const { config, speakersOnly, viewer, me, messages, hasMore, notices, loadOlder, addLocal } = useChatStream(open);
  const [requests, setRequests] = useState<PublicRequest[]>([]);

  // Pedidos: sondeo suave solo con su pestaña a la vista (los mensajes llegan en vivo).
  useEffect(() => {
    if (!open || tab !== "requests") return;
    let alive = true;
    const pull = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const q = await fetch("/api/chat/requests", { cache: "no-store" });
        if (q.ok && alive) setRequests(((await q.json()) as RequestsResponse).requests);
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
  }, [open, tab]);

  // Esc cierra el panel.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <section id="chat-panel" role="dialog" aria-label="Chat de la radio" className="chat-panel">
      <header className="chat-head">
        <div role="tablist" aria-label="Chat" className="flex gap-1.5">
          <button role="tab" type="button" aria-selected={tab === "chat"} className={tab === "chat" ? "btn btn-accent !px-3 !py-1" : "btn !px-3 !py-1"} onClick={() => setTab("chat")}>
            Chat
          </button>
          <button role="tab" type="button" aria-selected={tab === "requests"} className={tab === "requests" ? "btn btn-accent !px-3 !py-1" : "btn !px-3 !py-1"} onClick={() => setTab("requests")}>
            Pedir canción
          </button>
        </div>
        <button type="button" className="btn-icon !size-8" onClick={onClose} aria-label="Cerrar el chat">
          ✕
        </button>
      </header>
      {tab === "chat" ? (
        <ChatTab notices={notices} config={config} viewer={viewer} me={me} speakersOnly={speakersOnly} hasMore={hasMore} loadOlder={loadOlder} messages={messages} onSent={addLocal} />
      ) : (
        <RequestsTab config={config} viewer={viewer} requests={requests} onCreated={() => void 0} />
      )}
    </section>
  );
}

function ChatTab({ config, viewer, me, speakersOnly, hasMore, loadOlder, messages, notices, onSent }: { notices: Notice[]; config: ChatConfig | null; viewer: Viewer | null; me: Me | null; speakersOnly: boolean; hasMore: boolean; loadOlder: () => Promise<void>; messages: PublicMessage[]; onSent: (m: PublicMessage) => void }) {
  if (config && !config.enabled) {
    return <p className="chat-off">El chat está en pausa. Vuelve cuando haya transmisión en vivo.</p>;
  }
  return (
    <>
      {me?.canModerate && <ModBar speakersOnly={speakersOnly} />}
      <MessageList messages={messages} me={me} hasMore={hasMore} loadOlder={loadOlder} notices={notices} />
      <Composer viewer={viewer} me={me} speakersOnly={speakersOnly} onSent={onSent} />
    </>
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
