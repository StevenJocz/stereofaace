"use client";

import { useState } from "react";
import { postJson } from "./chat-client";

export type BubbleStyle = { text: string; bubble: string };

/** Combinaciones listas (todas cumplen el contraste que exige el servidor). */
const PRESETS: BubbleStyle[] = [
  { text: "#ffffff", bubble: "#1f6f43" },
  { text: "#ffffff", bubble: "#7a1fa2" },
  { text: "#ffffff", bubble: "#1d4ed8" },
  { text: "#ffffff", bubble: "#b91c1c" },
  { text: "#111111", bubble: "#ffe066" },
  { text: "#111111", bubble: "#b6ff3c" },
  { text: "#111111", bubble: "#7dd3fc" },
  { text: "#ffffff", bubble: "#111827" },
];

/** Elige el color de la letra y el de la burbuja de tus mensajes; todos en la sala los ven. */
export function StylePicker({ initial, onSaved, onCancel }: { initial: BubbleStyle | null; onSaved: (s: BubbleStyle | null) => void; onCancel: () => void }) {
  const [style, setStyle] = useState<BubbleStyle>(initial ?? PRESETS[0]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    const r = await postJson("/api/chat/style", body);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    onSaved(body.reset ? null : style);
  };

  return (
    <div className="chat-picker chat-style" role="group" aria-label="Personalizar mis mensajes">
      <div className="chat-style-preview">
        <span className="chat-bubble-sample" style={{ background: style.bubble, color: style.text }}>Así se verán mis mensajes 🎶</span>
      </div>
      <div className="chat-draw-tools">
        {PRESETS.map((p) => (
          <button key={p.bubble + p.text} type="button" className="chat-swatch" style={{ background: p.bubble, color: p.text }} aria-label={`Combinación ${p.bubble} con letra ${p.text}`} aria-pressed={style.bubble === p.bubble && style.text === p.text} onClick={() => setStyle(p)}>
            A
          </button>
        ))}
      </div>
      <div className="chat-draw-tools">
        <label className="mono text-[0.62rem]">
          Letra
          <input type="color" value={style.text} onChange={(e) => setStyle({ ...style, text: e.target.value })} aria-label="Color de la letra" />
        </label>
        <label className="mono text-[0.62rem]">
          Burbuja
          <input type="color" value={style.bubble} onChange={(e) => setStyle({ ...style, bubble: e.target.value })} aria-label="Color de la burbuja" />
        </label>
      </div>
      {error && <p role="alert" className="chat-menu-error">{error}</p>}
      <div className="chat-draw-tools">
        <button type="button" className="btn btn-accent !px-3 !py-1" disabled={busy} onClick={() => void save({ text: style.text, bubble: style.bubble })}>Guardar</button>
        <button type="button" className="btn !px-3 !py-1" disabled={busy} onClick={() => void save({ reset: true })}>Quitar color</button>
        <button type="button" className="btn !px-3 !py-1" onClick={onCancel}>Cerrar</button>
      </div>
    </div>
  );
}
