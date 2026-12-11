"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const YT = /^yt:([\w-]{11})$/;
const MEDIA = /^(img|voice|draw):([0-9a-f-]{36})$/i;
const STICKER = /^sticker:([0-9a-f-]{36})$/i;

/** Video de YouTube: no se carga nada de YouTube hasta que alguien pulsa reproducir. */
function YouTube({ id }: { id: string }) {
  const [play, setPlay] = useState(false);
  return play ? (
    <iframe
      className="chat-yt"
      src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`}
      title="Video de YouTube"
      allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
      referrerPolicy="strict-origin-when-cross-origin"
      allowFullScreen
    />
  ) : (
    <button
      type="button"
      className="chat-yt chat-yt-poster"
      onClick={() => setPlay(true)}
      aria-label="Reproducir el video de YouTube"
    >
      <span aria-hidden="true">▶</span>
      <small className="mono">Video de YouTube · pulsa para reproducir</small>
    </button>
  );
}

/** Un sticker en el chat; con cuenta, la estrella lo guarda en tus favoritos (como «Agregar a favoritos» de WhatsApp). */
function ChatSticker({ id }: { id: string }) {
  const [state, setState] = useState<"idle" | "saved" | "login">("idle");
  const save = async () => {
    const r = await fetch("/api/chat/stickers", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, favorite: true }),
    }).catch(() => null);
    setState(r?.ok ? "saved" : r?.status === 401 ? "login" : "idle");
  };
  return (
    <span className="chat-sticker-wrap">
      {/* eslint-disable-next-line @next/next/no-img-element -- sticker servido por /api/chat/stickers */}
      <img
        src={`/api/chat/stickers/${id}`}
        alt="Sticker"
        className="chat-sticker"
        loading="lazy"
        width={160}
        height={160}
      />
      <button
        type="button"
        className="chat-sticker-save"
        disabled={state === "saved"}
        onClick={() => void save()}
      >
        {state === "saved"
          ? "★ Guardado"
          : state === "login"
            ? "Entra con tu cuenta"
            : "☆ Guardar"}
      </button>
    </span>
  );
}

/** Lo que trae un mensaje además del texto: video, imagen, dibujo o nota de voz. */
export function AttachmentView({ attachment }: { attachment: string | null }) {
  if (!attachment) return null;
  const yt = YT.exec(attachment);
  if (yt) return <YouTube id={yt[1]} />;
  const sticker = STICKER.exec(attachment);
  if (sticker) return <ChatSticker id={sticker[1]} />;
  const media = MEDIA.exec(attachment);
  if (!media) return null;
  const src = `/api/chat/media/${media[2]}`;
  if (media[1] === "voice")
    return (
      <audio
        className="chat-voice"
        controls
        preload="none"
        src={src}
        aria-label="Nota de voz"
      />
    );
  return (
    <ChatImage src={src} alt={media[1] === "draw" ? "Dibujo" : "Imagen"} />
  );
}

/** Imagen del chat: al tocarla se abre a pantalla completa y se cierra con la X, con Esc o tocando fuera. */
function ChatImage({ src, alt }: { src: string; alt: string }) {
  const [open, setOpen] = useState(false);
  const close = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    close.current?.focus();
    const keep = opener.current;
    const scroll = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = scroll;
      keep?.focus();
    };
  }, [open]);
  return (
    <>
      <button
        type="button"
        ref={opener}
        className="chat-media-link"
        aria-label={`Ver ${alt.toLowerCase()} a pantalla completa`}
        onClick={() => setOpen(true)}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- archivo del chat servido por /api/chat/media */}
        <img src={src} alt={alt} className="chat-media" loading="lazy" />
      </button>
      {open &&
        // En el body: dentro de la burbuja, su animación (transform) haría que "fixed" no cubriera la pantalla.
        createPortal(
          <div
            className="chat-lightbox"
            role="dialog"
            aria-modal="true"
            aria-label={alt}
            onClick={() => setOpen(false)}
          >
            <button
              type="button"
              ref={close}
              className="chat-lightbox-close"
              aria-label="Cerrar"
              onClick={() => setOpen(false)}
            >
              ✕
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element -- archivo del chat servido por /api/chat/media */}
            <img src={src} alt={alt} onClick={(e) => e.stopPropagation()} />
          </div>,
          document.body,
        )}
    </>
  );
}
