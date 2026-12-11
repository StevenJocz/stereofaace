"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CHAT_GIFS } from "@/modules/chat/gifs";
import type { PublicMessage } from "@/modules/chat/service";
import { postJson, type Me, type Viewer } from "./chat-client";
import { EMOJI_GROUPS } from "./emojis";
import { AsLine, AuthGate } from "./parts";

type MyGif = { id: string; key: string; url: string };

/** Redactor de una sala: texto, emojis, GIF y los avisos de por qué no se puede escribir. */
export function Composer({ room = "general", viewer, me, speakersOnly, onSent, placeholder = "Escribe un mensaje…" }: { room?: string; viewer: Viewer | null; me: Me | null; speakersOnly: boolean; onSent: (m: PublicMessage) => void; placeholder?: string }) {
  const [text, setText] = useState("");
  const [announce, setAnnounce] = useState(false);
  const [picker, setPicker] = useState<"emoji" | "gif" | null>(null);
  const [group, setGroup] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mine, setMine] = useState<MyGif[]>([]);
  const [shared, setShared] = useState<MyGif[]>([]);
  const [upBusy, setUpBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const send = useCallback(
    async (payload: { text?: string; gif?: string; announce?: boolean }) => {
      setBusy(true);
      setError(null);
      const r = await postJson<{ message: PublicMessage }>("/api/chat/messages", { ...payload, room });
      setBusy(false);
      if (!r.ok) return setError(r.error);
      onSent(r.data.message);
      setText("");
      setAnnounce(false);
      setPicker(null);
    },
    [onSent, room],
  );

  // Mis GIF: se cargan al abrir la bandeja de GIF (solo con cuenta).
  useEffect(() => {
    if (picker !== "gif" || !viewer?.signedIn) return;
    let alive = true;
    fetch("/api/chat/gifs", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ gifs: MyGif[]; shared: MyGif[] }>) : null))
      .then((d) => {
        if (d && alive) {
          setMine(d.gifs);
          setShared(d.shared);
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [picker, viewer?.signedIn]);

  const uploadGif = async (file: File | undefined) => {
    if (!file) return;
    setUpBusy(true);
    setError(null);
    const fd = new FormData();
    fd.append("file", file);
    try {
      const res = await fetch("/api/chat/gifs", { method: "POST", body: fd });
      const body = (await res.json().catch(() => ({}))) as { gif?: MyGif; error?: string };
      if (!res.ok || !body.gif) throw new Error(body.error ?? "No se pudo subir el GIF.");
      setMine((cur) => [...cur, body.gif!]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo subir el GIF.");
    } finally {
      setUpBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const removeGif = async (id: string) => {
    setError(null);
    const res = await fetch(`/api/chat/gifs?id=${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => null);
    if (res?.ok) setMine((cur) => cur.filter((g) => g.id !== id));
    else setError("No se pudo borrar el GIF.");
  };

  const restricted = speakersOnly && !me?.canSpeakRestricted;

  return (
    <>
      {picker === "emoji" && (
        <div className="chat-picker" role="group" aria-label="Emojis">
          <div className="flex gap-1">
            {EMOJI_GROUPS.map((g, i) => (
              <button key={g.label} type="button" className="chat-emoji-tab" aria-pressed={group === i} aria-label={g.label} onClick={() => setGroup(i)}>
                {g.icon}
              </button>
            ))}
          </div>
          <div className="chat-emoji-grid">
            {EMOJI_GROUPS[group].items.map((e) => (
              <button
                key={e}
                type="button"
                onClick={() => {
                  setText((t) => (t + e).slice(0, 1000));
                  inputRef.current?.focus();
                }}
              >
                {e}
              </button>
            ))}
          </div>
        </div>
      )}
      {picker === "gif" && (
        <div className="chat-picker" role="group" aria-label="GIFs">
          <div className="chat-gif-grid">
            {CHAT_GIFS.map((g) => (
              <button key={g.key} type="button" disabled={busy} onClick={() => void send({ gif: g.key })} aria-label={`Enviar GIF: ${g.label}`} title={g.label}>
                {/* eslint-disable-next-line @next/next/no-img-element -- GIF propio de /public */}
                <img src={g.src} alt="" width={64} height={64} loading="lazy" />
              </button>
            ))}
          </div>
          <div className="chat-mygifs">
            <div className="flex items-center justify-between gap-2">
              <p className="mono text-[0.62rem] text-accent-ink">Mis GIF ({mine.length}/12)</p>
              <label className="btn !px-2.5 !py-1 !text-[0.62rem]" aria-disabled={upBusy}>
                {upBusy ? "Subiendo…" : "Subir GIF"}
                <input ref={fileRef} type="file" accept="image/gif" hidden disabled={upBusy || mine.length >= 12} onChange={(e) => void uploadGif(e.target.files?.[0])} />
              </label>
            </div>
            <p className="mono muted text-[0.58rem]">Solo GIF de hasta 2 MB y 600×600 px. Los que subes los puede usar cualquier persona del chat.</p>
            {mine.length > 0 && (
              <div className="chat-gif-grid">
                {mine.map((g) => (
                  <span key={g.id} className="chat-mygif">
                    <button type="button" disabled={busy} onClick={() => void send({ gif: g.key })} aria-label="Enviar mi GIF">
                      {/* eslint-disable-next-line @next/next/no-img-element -- GIF propio servido por /s */}
                      <img src={g.url} alt="" width={64} height={64} loading="lazy" />
                    </button>
                    <button type="button" className="chat-mygif-x" onClick={() => void removeGif(g.id)} aria-label="Borrar este GIF">
                      ✕
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
          {shared.length > 0 && (
            <div className="chat-mygifs">
              <p className="mono text-[0.62rem] text-accent-ink">Comunidad ({shared.length})</p>
              <div className="chat-gif-grid">
                {shared.map((g) => (
                  <button key={g.id} type="button" disabled={busy} onClick={() => void send({ gif: g.key })} aria-label="Enviar este GIF de la comunidad">
                    {/* eslint-disable-next-line @next/next/no-img-element -- GIF de otra persona servido por /s */}
                    <img src={g.url} alt="" width={64} height={64} loading="lazy" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {viewer && !viewer.signedIn ? (
        <div className="chat-compose">
          <AuthGate what="hablar en el chat" />
        </div>
      ) : viewer && viewer.nickname === null ? (
        <div className="chat-compose">
          <p className="mono text-[0.68rem] text-[#ff8a8a]">Tu cuenta está suspendida del chat.</p>
        </div>
      ) : me?.blocked === "banned" || restricted ? (
        <div className="chat-compose">
          <p role="status" className="mono text-[0.68rem] text-[#ff8a8a]">
            {me?.blocked === "banned" ? "Te expulsaron del chat." : "Ahora solo escriben los altavoces."}
          </p>
        </div>
      ) : (
        <form
          className="chat-compose"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) void send({ text, announce });
          }}
        >
          {me?.blocked === "muted" && <p role="status" className="mono muted text-[0.62rem]">El equipo silenció este chat para ti por un rato.</p>}
          {me?.canAnnounce && (
            <label className="mono flex items-center gap-1.5 text-[0.62rem]">
              <input type="checkbox" checked={announce} onChange={(e) => setAnnounce(e.target.checked)} />
              Publicar como anuncio
            </label>
          )}
          {error && (
            <p role="alert" className="mono text-[0.68rem] text-[#ff8a8a]">
              {error}
            </p>
          )}
          <div className="flex items-center gap-1.5">
            <button type="button" className="btn-icon !size-9" aria-pressed={picker === "emoji"} aria-label="Emojis" onClick={() => setPicker(picker === "emoji" ? null : "emoji")} disabled={!viewer}>
              😊
            </button>
            <button type="button" className="btn-icon !size-9 mono !text-[0.62rem]" aria-pressed={picker === "gif"} aria-label="GIFs" onClick={() => setPicker(picker === "gif" ? null : "gif")} disabled={!viewer}>
              GIF
            </button>
            <input ref={inputRef} className="input !py-2" value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} placeholder={placeholder} aria-label="Mensaje" disabled={!viewer} />
            <button type="submit" className="btn btn-accent !px-3 !py-2" disabled={busy || !viewer || !text.trim()}>
              Enviar
            </button>
          </div>
          {viewer?.nickname && <AsLine nickname={viewer.nickname} />}
        </form>
      )}
    </>
  );
}
