"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CHAT_GIFS } from "@/modules/chat/gifs";
import type { PublicMessage } from "@/modules/chat/service";
import { postJson, type Me, type Viewer } from "./chat-client";
import { EMOJI_GROUPS } from "./emojis";
/** Debe coincidir con MAX_MESSAGE_CHARS del servidor, que es quien lo exige. */
const MAX_CHARS = 200;
import { DrawBoard } from "./DrawBoard";
import { StickerBank } from "./StickerBank";
import { StylePicker, type BubbleStyle } from "./StylePicker";
import { GuestForm } from "./GuestForm";
import { AsLine } from "./parts";
import { VoiceRecorder } from "./VoiceRecorder";

/** Reduce la foto en el navegador (tamaño y peso; además quita los datos EXIF) antes de subirla. */
async function shrinkImage(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  for (const q of [0.85, 0.7, 0.55, 0.4]) {
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", q));
    if (blob && blob.size <= 1_700_000) return blob;
  }
  throw new Error("too big");
}

type MyGif = { id: string; key: string; url: string };

/** Redactor de una sala: texto, emojis, GIF y los avisos de por qué no se puede escribir. */
export function Composer({ room = "general", viewer, me, speakersOnly, onSent, placeholder = "Escribe un mensaje…", hideAs = false }: { room?: string; viewer: Viewer | null; me: Me | null; speakersOnly: boolean; onSent: (m: PublicMessage) => void; placeholder?: string; /** Quien lo usa ya muestra «Participas como» en otro sitio. */ hideAs?: boolean }) {
  const [text, setText] = useState("");
  const [announce, setAnnounce] = useState(false);
  const [picker, setPicker] = useState<"emoji" | "gif" | "youtube" | "draw" | "voice" | "style" | "stickers" | null>(null);
  const [myStyle, setMyStyle] = useState<BubbleStyle | null | undefined>(undefined);
  const [ytUrl, setYtUrl] = useState("");
  const [menu, setMenu] = useState(false);
  const imgRef = useRef<HTMLInputElement>(null);
  const [group, setGroup] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mine, setMine] = useState<MyGif[]>([]);
  const [shared, setShared] = useState<MyGif[]>([]);
  const [upBusy, setUpBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const send = useCallback(
    async (payload: { text?: string; gif?: string; announce?: boolean; youtube?: string; sticker?: string }) => {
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

  /** Imagen, voz o dibujo: se sube aparte (formulario) y llega como un mensaje más. */
  const sendFile = async (kind: "img" | "voice" | "draw", blob: Blob, name: string) => {
    setBusy(true);
    setError(null);
    const fd = new FormData();
    fd.append("file", new File([blob], name, { type: blob.type }));
    fd.append("kind", kind);
    fd.append("room", room);
    if (text.trim()) fd.append("text", text);
    try {
      const res = await fetch("/api/chat/media", { method: "POST", body: fd });
      const body = (await res.json().catch(() => ({}))) as { message?: PublicMessage; error?: string };
      if (!res.ok || !body.message) throw new Error(body.error ?? "No se pudo enviar el archivo.");
      onSent(body.message);
      setText("");
      setPicker(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo enviar el archivo.");
    } finally {
      setBusy(false);
    }
  };

  const pickImage = async (file: File | undefined) => {
    if (imgRef.current) imgRef.current.value = "";
    if (!file) return;
    if (file.type === "image/gif") return setError("Para GIF usa el botón GIF.");
    if (!file.type.startsWith("image/")) return setError("Elige una imagen.");
    try {
      await sendFile("img", await shrinkImage(file), "foto.jpg");
    } catch {
      setError("No se pudo preparar la imagen.");
    }
  };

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
  const guest = viewer?.guest === true;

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
                  setPicker(null);
                  inputRef.current?.focus();
                }}
              >
                {e}
              </button>
            ))}
          </div>
        </div>
      )}
      {picker === "youtube" && (
        <form
          className="chat-picker"
          aria-label="Video de YouTube"
          onSubmit={(e) => {
            e.preventDefault();
            if (ytUrl.trim()) void send({ youtube: ytUrl.trim(), text: text.trim() || undefined }).then(() => setYtUrl(""));
          }}
        >
          <p className="mono muted text-[0.62rem]">Pega el enlace de un video de YouTube. Se reproduce dentro del chat.</p>
          <div className="flex gap-2">
            <input className="input !py-2" value={ytUrl} onChange={(e) => setYtUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" aria-label="Enlace de YouTube" inputMode="url" />
            <button type="submit" className="btn btn-accent !px-3 !py-2" disabled={busy || !ytUrl.trim()}>
              Enviar video
            </button>
          </div>
        </form>
      )}
      {picker === "stickers" && <StickerBank busy={busy} onPick={(id) => void send({ sticker: id })} onClose={() => setPicker(null)} />}
      {picker === "style" && <StylePicker initial={myStyle === undefined ? (viewer?.style ?? null) : myStyle} onSaved={(s) => { setMyStyle(s); setPicker(null); }} onCancel={() => setPicker(null)} />}
      {picker === "draw" && <DrawBoard busy={busy} onSend={(png) => void sendFile("draw", png, "dibujo.png")} onCancel={() => setPicker(null)} />}
      {picker === "voice" && <VoiceRecorder busy={busy} onSend={(a) => void sendFile("voice", a, "nota.webm")} onCancel={() => setPicker(null)} />}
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

      {viewer && !viewer.signedIn && !viewer.guest ? (
        <div className="chat-compose">
          <GuestForm />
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
          <div className="chat-bar">
            <input ref={imgRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => void pickImage(e.target.files?.[0])} />
            {!guest && (
            <div className="chat-plus">
              <button type="button" className="chat-bar-btn" aria-label="Adjuntar" aria-expanded={menu} aria-haspopup="menu" disabled={!viewer} onClick={() => setMenu(!menu)}>
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
              </button>
              {menu && (
                <div className="chat-attach-menu" role="menu">
                  <button type="button" role="menuitem" disabled={busy} onClick={() => { setMenu(false); imgRef.current?.click(); }}>🖼 Imagen</button>
                  <button type="button" role="menuitem" onClick={() => { setMenu(false); setPicker("youtube"); }}>▶ Video de YouTube</button>
                  <button type="button" role="menuitem" onClick={() => { setMenu(false); setPicker("draw"); }}>🎨 Dibujo</button>
                  <button type="button" role="menuitem" onClick={() => { setMenu(false); setPicker("stickers"); }}>✨ Stickers</button>
                  <button type="button" role="menuitem" onClick={() => { setMenu(false); setPicker("style"); }}>🖌 Mis colores</button>
                  <button type="button" role="menuitem" onClick={() => { setMenu(false); setPicker("gif"); }}>GIF</button>
                </div>
              )}
            </div>
            )}
            <button type="button" className="chat-bar-btn" aria-pressed={picker === "emoji"} aria-label="Emojis" disabled={!viewer} onClick={() => setPicker(picker === "emoji" ? null : "emoji")}>
              😊
            </button>
            <input ref={inputRef} className="chat-bar-input" value={text} maxLength={MAX_CHARS} onChange={(e) => setText(e.target.value)} onFocus={() => setMenu(false)} placeholder={placeholder} aria-label="Mensaje" disabled={!viewer} />
            {text.length > 0 && <span className={`chat-count${text.length >= MAX_CHARS ? " is-full" : ""}`} aria-live="off">{text.length} / {MAX_CHARS}</span>}
            {text.trim() || guest ? (
              <button type="submit" className="chat-bar-go" aria-label="Enviar" disabled={busy || !viewer || !text.trim()}>
                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M3 20.5v-6.8l9-1.7-9-1.7V3.5L22 12 3 20.5Z" /></svg>
              </button>
            ) : (
              <button type="button" className="chat-bar-go" aria-label="Grabar nota de voz" disabled={!viewer} onClick={() => setPicker(picker === "voice" ? null : "voice")}>
                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V22h2v-3.1A7 7 0 0 0 19 12h-2Z" /></svg>
              </button>
            )}
          </div>
          {viewer?.nickname && !guest && !hideAs && <AsLine nickname={viewer.nickname} />}
          {viewer?.nickname && guest && (
            <p className="mono muted text-[0.6rem]">
              Invitado: <strong className="text-fg">{viewer.nickname}</strong> · <a href="/spaces/registro" className="underline">Crea tu cuenta gratis</a> para enviar imágenes, notas de voz y más.
            </p>
          )}
        </form>
      )}
    </>
  );
}
