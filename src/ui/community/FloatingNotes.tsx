import "./community.css";

/** [posición horizontal %, segundos que tarda en subir, retraso, tamaño rem, color, símbolo] */
const NOTES: [number, number, number, number, string, string][] = [
  [4, 11, 0, 1.3, "var(--accent-ink)", "♪"],
  [13, 14, 5, 1.8, "#a78bfa", "♫"],
  [22, 9, 2.5, 1, "#38bdf8", "♩"],
  [31, 13, 8, 1.5, "#f472b6", "♪"],
  [40, 10, 4, 1.1, "var(--accent-ink)", "♬"],
  [49, 15, 1, 2, "#a78bfa", "♪"],
  [58, 12, 6.5, 1.2, "#fbbf24", "♫"],
  [66, 9.5, 3, 1.6, "#38bdf8", "♪"],
  [74, 13.5, 9.5, 1, "#f472b6", "♬"],
  [82, 11.5, 1.8, 1.9, "var(--accent-ink)", "♫"],
  [89, 14.5, 7, 1.2, "#a78bfa", "♩"],
  [95, 10.5, 4.8, 1.4, "#fbbf24", "♪"],
];

/** Notas musicales que suben por detrás de la conversación. Solo adorno: no reciben clics ni se anuncian. */
export function FloatingNotes() {
  return (
    <div className="fn-layer" aria-hidden="true">
      {NOTES.map(([x, secs, delay, size, color, glyph]) => (
        <span key={x} className="fn-lane" style={{ left: `${x}%`, color, fontSize: `${size}rem`, animationDuration: `${secs}s`, animationDelay: `-${delay}s` }}>
          <span>{glyph}</span>
        </span>
      ))}
    </div>
  );
}
