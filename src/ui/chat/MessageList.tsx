"use client";

import { useEffect, useRef } from "react";
import { gifByKey } from "@/modules/chat/gifs";
import type { PublicMessage } from "@/modules/chat/service";
import type { Me } from "./chat-client";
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

function Nick({ m, onPerson }: { m: PublicMessage; onPerson?: (m: PublicMessage) => void }) {
  const className = m.role ? `chat-nick role-${m.role}` : "chat-nick";
  const content = (
    <>
      {m.nickname}
      {m.verified && <Check />}
    </>
  );
  return onPerson ? (
    <button type="button" className={className} onClick={() => onPerson(m)}>
      {content}
    </button>
  ) : (
    <span className={className}>{content}</span>
  );
}

/** Mensajes de una sala. Con `onPerson`, el nombre y el avatar abren la ficha de quien escribe. */
export function MessageList({ messages, me, hasMore, loadOlder, onPerson }: { messages: PublicMessage[]; me: Me | null; hasMore: boolean; loadOlder: () => Promise<void>; onPerson?: (m: PublicMessage) => void }) {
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
  }, [messages]);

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
      {messages.map((m) =>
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
            {me && (me.canModerate || me.assignable.length > 0) && <MessageMenu message={m} me={me} />}
          </div>
        ) : (
        <div key={m.id} className={m.kind === "announcement" ? "chat-msg chat-announcement" : "chat-msg"} data-mine={m.mine}>
          {m.kind === "announcement" && <p className="chat-announcement-label">Anuncio</p>}
          {onPerson && (
            <button type="button" className={m.role ? `chat-avatar role-${m.role}` : "chat-avatar"} onClick={() => onPerson(m)} aria-label={`Ver la ficha de ${m.nickname}`}>
              {m.nickname.replace(/^@/, "").slice(0, 2).toUpperCase()}
            </button>
          )}
          <Nick m={m} onPerson={onPerson} />
          {m.role && <span className={`chat-role role-${m.role}`}>{ROLE_LABEL[m.role]}</span>}
          <time className="mono muted text-[0.6rem]">{hhmm(m.at)}</time>
          {m.body && <p className="chat-body">{withEmoticons(m.body)}</p>}
          {gifView(m.gif) && (
            // eslint-disable-next-line @next/next/no-img-element -- GIF de la bandeja (/public) o propio de alguien (servido por /s)
            <img src={gifView(m.gif)!.src} alt={gifView(m.gif)!.label} className="chat-gif" width={96} height={96} loading="lazy" />
          )}
          {me && (me.canModerate || me.assignable.length > 0) && <MessageMenu message={m} me={me} />}
        </div>
        ),
      )}
    </div>
  );
}
