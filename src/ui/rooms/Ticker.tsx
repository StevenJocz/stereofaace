"use client";

import { linkify } from "./linkify";

/** Letras que cubren de sobra una pantalla ancha (unos 11 px cada una). */
const COPY_CHARS = 260;

/** Cinta que se desplaza con las reglas fijadas y los últimos anuncios reales de la sala. */
export function Ticker({ rules, pinned, announcements }: { rules: string | null; pinned: string[]; announcements: { id: number; nickname: string; body: string | null }[] }) {
  const items = [
    ...(rules ? [{ key: "reglas", label: null, text: rules.replace(/\s+/g, " ") }] : []),
    ...pinned.map((text, i) => ({ key: `fijo-${i}`, label: null, text })),
    ...announcements.map((a) => ({ key: String(a.id), label: `Anuncio · ${a.nickname}`, text: a.body ?? "" })),
  ];
  if (items.length === 0) return null;
  // Cada copia debe ser más ancha que la pantalla; si no, se ve el hueco y el salto al volver a empezar.
  const chars = items.reduce((n, i) => n + (i.label?.length ?? 0) + i.text.length + 5, 0);
  const times = Math.ceil(COPY_CHARS / chars);
  const track = (hidden: boolean) => (
    <ul aria-hidden={hidden || undefined}>
      {Array.from({ length: times }, (_, n) =>
        items.map((i) => (
          <li key={`${n}-${i.key}`} aria-hidden={n > 0 || undefined}>
            <span className="salas-ticker-arrow" aria-hidden="true">→</span>
            {i.label && <span className="salas-ticker-label mono">{i.label}</span>}
            {linkify(i.text, hidden || n > 0)}
          </li>
        )),
      )}
    </ul>
  );
  return (
    <div className="salas-ticker" role="region" aria-label="Reglas y anuncios de la sala" tabIndex={0}>
      <div className="salas-ticker-track" style={{ ["--ticker-s" as string]: `${Math.round(chars * times * 0.14)}s` }}>
        {track(false)}
        {track(true)}
      </div>
    </div>
  );
}
