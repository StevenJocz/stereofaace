"use client";

import { useEffect, useRef, useState } from "react";

const COLORS = ["#111111", "#e5484d", "#f5a524", "#d4ff3a", "#30a46c", "#0091ff", "#8e4ec6", "#ffffff"];
const W = 600;
const H = 360;

/** Tablero para dibujar con el dedo o el mouse; entrega un PNG. */
export function DrawBoard({ busy, onSend, onCancel }: { busy: boolean; onSend: (png: Blob) => void; onCancel: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [color, setColor] = useState(COLORS[0]);
  const [size, setSize] = useState(4);
  const [empty, setEmpty] = useState(true);

  const clear = () => {
    const c = ref.current?.getContext("2d");
    if (!c) return;
    c.fillStyle = "#ffffff";
    c.fillRect(0, 0, W, H);
    setEmpty(true);
  };
  useEffect(clear, []);

  const at = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };
  const draw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = ref.current?.getContext("2d");
    const from = last.current;
    if (!c || !from) return;
    const to = at(e);
    c.strokeStyle = color;
    c.lineWidth = size;
    c.lineCap = "round";
    c.lineJoin = "round";
    c.beginPath();
    c.moveTo(from.x, from.y);
    c.lineTo(to.x, to.y);
    c.stroke();
    last.current = to;
    setEmpty(false);
  };

  return (
    <div className="chat-picker" role="group" aria-label="Tablero de dibujo">
      <canvas
        ref={ref}
        width={W}
        height={H}
        className="chat-draw"
        aria-label="Lienzo: dibuja aquí"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          last.current = at(e);
          draw(e);
        }}
        onPointerMove={draw}
        onPointerUp={() => (last.current = null)}
        onPointerCancel={() => (last.current = null)}
      />
      <div className="chat-draw-tools">
        {COLORS.map((c) => (
          <button key={c} type="button" className="chat-swatch" style={{ background: c }} aria-label={`Color ${c}`} aria-pressed={color === c} onClick={() => setColor(c)} />
        ))}
        <label className="mono text-[0.62rem]">
          Grosor
          <input type="range" min={2} max={20} value={size} onChange={(e) => setSize(Number(e.target.value))} />
        </label>
        <button type="button" className="btn !px-2.5 !py-1 !text-[0.62rem]" onClick={clear}>
          Borrar todo
        </button>
        <span className="flex-1" />
        <button type="button" className="btn !px-2.5 !py-1 !text-[0.62rem]" onClick={onCancel}>
          Cancelar
        </button>
        <button type="button" className="btn btn-accent !px-2.5 !py-1 !text-[0.62rem]" disabled={busy || empty} onClick={() => ref.current?.toBlob((b) => b && onSend(b), "image/png")}>
          {busy ? "Enviando…" : "Enviar dibujo"}
        </button>
      </div>
    </div>
  );
}
