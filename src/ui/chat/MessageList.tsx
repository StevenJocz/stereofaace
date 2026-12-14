"use client";

import { useEffect, useRef } from "react";
import { gifByKey } from "@/modules/chat/gifs";
import type { PublicMessage } from "@/modules/chat/service";
import type { Me } from "./chat-client";
import type { Notice } from "./useChatStream";
import { AttachmentView } from "./Attachments";
import { withEmoticons } from "./emojis";
import { MessageMenu, ROLE_LABEL } from "./MessageMenu";
import { Check } from "./parts";
import "./roles.css";

/** Origen de la imagen de un GIF del chat: de la bandeja (clave corta) o propio de alguien («u:<id>», servido por /s). */
const gifView = (key: string | null): { src: string; label: string } | null => {
  if (!key) return null;
  const g = gifByKey(key);
  if (g) return { src: g.src, label: g.label };
  return /^u:[0-9a-f-]{36}$/i.test(key) ? { src: `/s/${key.slice(2)}`, label: "GIF" } : null;
};
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit", timeZone: "America/Bogota", hour12: false });

/** Mensajes seguidos de la misma persona (hasta 5 min): se agrupan como en WhatsApp. */
function sameAuthor(prev: PublicMessage | undefined, m: PublicMessage): boolean {
  return Boolean(prev && prev.kind === "message" && m.kind === "message" && prev.nickname === m.nickname && prev.mine === m.mine && prev.guest === m.guest && Date.parse(m.at) - Date.parse(prev.at) < 5 * 60_000);
}

function Nick({ m, onPerson }: { m: PublicMessage; onPerson?: (m: PublicMessage) => void }) {
  const className = m.role ? `chat-nick role-${m.role}` : m.guest ? "chat-nick chat-nick-guest" : "chat-nick";
  // Sin rango ni invitado: un tono propio por persona, estable, como los nombres de un grupo de WhatsApp.
  const tone = m.role || m.guest ? undefined : { color: `hsl(${[...m.nickname].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)} 72% 68%)` };
  const content = (
    <>
      {m.nickname}
      {m.verified && <Check />}
    </>
  );
  return onPerson ? (
    <button type="button" className={className} style={tone} onClick={() => onPerson(m)}>
      {content}
    </button>
  ) : (
    <span className={className} style={tone}>{content}</span>
  );
}

/** Mensajes de una sala. Con `onPerson`, el nombre y el avatar abren la ficha de quien escribe. */
function Welcome({ name, room }: { name: string; room: string }) {
  return (
    <p className="chat-welcome" role="status">
      <span className="chat-welcome-ico" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M3 9v6h4l5 4V5L7 9H3Zm13.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4Zm-2.5-8.2v2.1a7 7 0 0 1 0 12.2v2.1a9 9 0 0 0 0-16.4Z" /></svg>
      </span>
      <span>
        Bienvenido/a <strong>{name}</strong> a la sala <strong>{room}</strong>.
      </span>
    </p>
  );
}

export function MessageList({ messages, me, hasMore, loadOlder, onPerson, notices = [], roomTitle = "General" }: { messages: PublicMessage[]; me: Me | null; hasMore: boolean; loadOlder: () => Promise<void>; onPerson?: (m: PublicMessage) => void; notices?: Notice[]; roomTitle?: string }) {
  const listRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const lastId = useRef(0);

  useEffect(() => {
    const el = listRef.current;
    const last = messages[messages.length - 1];
    // Se sigue la conversación si se estaba abajo, o si lo nuevo lo escribió quien mira.
    const sentByMe = Boolean(last && last.mine && last.id > lastId.current);
    lastId.current = last?.id ?? 0;
    if (sentByMe) stick.current = true;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages, notices]);

  return (
    <div
      ref={listRef}
      className="chat-list"
      onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
      }}
      aria-live="polite"
    >
      {messages.length === 0 && <p className="mono muted p-3 text-[0.74rem]">Aún no hay mensajes. ¡Escribe el primero!</p>}
      {hasMore && (
        <button
          type="button"
          className="btn mx-3 mb-1 !px-3 !py-1 !text-[0.62rem]"
          onClick={async () => {
            // Mantiene a la vista lo que se estaba leyendo al insertar mensajes por encima.
            const el = listRef.current;
            const fromBottom = el ? el.scrollHeight - el.scrollTop : 0;
            stick.current = false;
            await loadOlder();
            requestAnimationFrame(() => {
              if (el) el.scrollTop = el.scrollHeight - fromBottom;
            });
          }}
        >
          Cargar anteriores
        </button>
      )}
      {notices.filter((n) => messages.length === 0 || n.afterId < messages[0].id).map((n) => <Welcome key={`w${n.key}`} name={n.name} room={roomTitle} />)}
      {messages.map((m, i) => [
        m.kind === "request" ? (
          <div key={m.id} className="chat-request-card" data-mine={m.mine}>
            <span className="chat-request-disc" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
                <path d="M9 17V5l10-2v12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                <circle cx="6.5" cy="17.5" r="2.5" />
                <circle cx="16.5" cy="15.5" r="2.5" />
              </svg>
            </span>
            <div className="min-w-0 flex-1">
              <p className="mono text-[0.6rem] text-accent-ink">
                {onPerson ? <button type="button" className="font-bold text-fg" onClick={() => onPerson(m)}>{m.nickname}</button> : <strong className="text-fg">{m.nickname}</strong>}{m.verified && <Check />} pidió una canción
              </p>
              <p className="chat-request-title">{m.body}</p>
              {m.artist && <p className="chat-request-artist">{m.artist}</p>}
              {m.note && <p className="chat-request-note">“{m.note}”</p>}
            </div>
            <time className="mono muted self-start text-[0.58rem]">{hhmm(m.at)}</time>
            {me && Number.isInteger(m.id) && (me.canModerate || me.assignable.length > 0) && <MessageMenu message={m} me={me} />}
          </div>
        ) : (
        <div key={m.id} className={`${m.kind === "announcement" ? "chat-msg chat-announcement" : "chat-msg"}${sameAuthor(messages[i - 1], m) ? " is-follow" : ""}`} data-mine={m.mine}>
          {onPerson && !m.mine && Number.isInteger(m.id) && (
            <button type="button" className={m.role ? `chat-avatar role-${m.role}` : m.guest ? "chat-avatar chat-avatar-guest" : "chat-avatar"} onClick={() => onPerson(m)} aria-label={`Ver la ficha de ${m.nickname}`}>
              {m.nickname.replace(/^@/, "").slice(0, 2).toUpperCase()}
            </button>
          )}
          <div className={m.attachment?.startsWith("sticker:") ? "chat-bubble is-sticker" : "chat-bubble"} style={m.style ? { background: m.style.bubble, color: m.style.text } : undefined}>
            {m.kind === "announcement" && <p className="chat-announcement-label">Anuncio</p>}
            {!m.mine && (
              <div className="chat-bubble-head">
                <Nick m={m} onPerson={Number.isInteger(m.id) ? onPerson : undefined} />
                {m.role && <span className={`chat-role role-${m.role}`}>{ROLE_LABEL[m.role]}</span>}
                {m.guest && <span className="chat-guest-tag">Invitado</span>}
              </div>
            )}
            {m.body && <p className="chat-body">{withEmoticons(m.body)}</p>}
            {gifView(m.gif) && (
              // eslint-disable-next-line @next/next/no-img-element -- GIF de la bandeja (/public) o propio de alguien (servido por /s)
              <img src={gifView(m.gif)!.src} alt={gifView(m.gif)!.label} className="chat-gif" width={96} height={96} loading="lazy" />
            )}
            <AttachmentView attachment={m.attachment} />
            <div className="chat-bubble-foot">
              {me && Number.isInteger(m.id) && (me.canModerate || me.assignable.length > 0) && <MessageMenu message={m} me={me} />}
              <time className="mono">{hhmm(m.at)}</time>
            </div>
          </div>
        </div>
        ),
        ...notices
          .filter((n) => n.afterId >= m.id && (i === messages.length - 1 || n.afterId < messages[i + 1].id))
          .map((n) => <Welcome key={`w${n.key}`} name={n.name} room={roomTitle} />),
      ])}
    </div>
  );
}
