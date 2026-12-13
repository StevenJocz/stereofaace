import type { ReactNode } from "react";

/** `[texto](destino)` o una dirección suelta. Solo http(s) y rutas del sitio: ni `javascript:` ni `//otro-sitio`. */
const LINK = /\[([^\]]{1,80})\]\(((?:https?:\/\/|\/(?![/\\]))[^\s)]*)\)|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?"'])/g;

/** El texto con sus enlaces listos para tocar; se abren en otra pestaña para no salir de la sala. */
export function linkify(text: string, hidden = false): ReactNode[] {
  const out: ReactNode[] = [];
  let at = 0;
  for (const m of text.matchAll(LINK)) {
    if (m.index > at) out.push(text.slice(at, m.index));
    const href = m[2] ?? m[3];
    out.push(
      <a key={m.index} href={href} target="_blank" rel="noopener noreferrer nofollow" tabIndex={hidden ? -1 : undefined} className="underline">
        {m[1] ?? href.replace(/^https?:\/\/(www\.)?/, "")}
      </a>,
    );
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}
