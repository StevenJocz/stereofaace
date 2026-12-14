"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { Disc } from "./Disc";

const STEPS = [
  ["Recibida", "Ya la tenemos."],
  ["La escuchamos", "Alguien de la cabina le da play."],
  ["Al aire", "Si entra, suena en StereoFace Radio."],
] as const;

/** Lo que ve la banda cuando su canción ya llegó. */
export function Sent({ artist, song, photo, onAgain }: { artist: string; song: string; photo: string | null; onAgain: () => void }) {
  const box = useRef<HTMLElement>(null);
  // La confirmación debe verse sin buscarla: el botón de envío estaba al final de la página.
  useEffect(() => {
    // Con llaves: algunos navegadores devuelven una promesa y React la tomaría por limpieza.
    box.current?.scrollIntoView({ block: "start" });
  }, []);
  return (
    <section ref={box} className="sub-sent" role="status">
      <div className="sub-burst" aria-hidden="true">
        {Array.from({ length: 18 }, (_, i) => (
          <i key={i} style={{ ["--i" as string]: i }} />
        ))}
      </div>
      <Disc photo={photo} spinning />
      <p className="mono text-accent-ink">Canción enviada</p>
      <h2 className="display-up sub-sent-title">¡Ya está en la cabina!</h2>
      <p className="sub-sent-song">
        <strong>{artist}</strong>, «{song}» llegó bien. Te escribiremos al correo que dejaste.
      </p>
      <ol className="sub-track">
        {STEPS.map(([title, text], i) => (
          <li key={title} className={i === 0 ? "is-done" : undefined}>
            <span className="mono">{i === 0 ? "✓" : `0${i + 1}`}</span>
            <strong>{title}</strong>
            <small>{text}</small>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap justify-center gap-3">
        <Link href="/radio" className="btn btn-accent">
          Escuchar la radio
        </Link>
        <button type="button" className="btn" onClick={onAgain}>
          Enviar otra canción
        </button>
      </div>
    </section>
  );
}
