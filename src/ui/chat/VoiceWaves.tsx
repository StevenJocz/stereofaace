"use client";

import { useEffect, useRef, type RefObject } from "react";

/** Cuánto se salen las ondas: cabe en el margen de la lista, así la burbuja no tiene que moverse para dejarles sitio. */
const PAD = 11;
const STEP = 3;
const LINES = 7;
const COLORS = ["#4ade80", "#facc15", "#22d3ee", "#38bdf8", "#c084fc"];

/** Altura de la onda (0 a 1) en la fracción `u` de la vuelta. Frecuencias enteras: el final empalma con el principio. */
export function swell(u: number, t: number): number {
  const turn = u * 2 * Math.PI;
  const peaks = Math.abs(Math.sin(turn * 7 + t * 1.9));
  const tide = 0.55 + 0.45 * Math.sin(turn * 3 - t * 2.7);
  return Math.pow(peaks, 1.6) * tide;
}

export const perimeter = (w: number, h: number, r: number) => 2 * (w - 2 * r) + 2 * (h - 2 * r) + 2 * Math.PI * r;

/** Punto del borde redondeado a `d` píxeles del inicio (arriba a la izquierda, en el sentido del reloj) y su dirección hacia fuera. */
export function contour(w: number, h: number, r: number, d: number): { x: number; y: number; nx: number; ny: number } {
  const arc = (Math.PI / 2) * r;
  const corner = (cx: number, cy: number, from: number, t: number) => {
    const a = from + t / r;
    return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a), nx: Math.cos(a), ny: Math.sin(a) };
  };
  let t = d % perimeter(w, h, r);
  if (t < w - 2 * r) return { x: r + t, y: 0, nx: 0, ny: -1 };
  t -= w - 2 * r;
  if (t < arc) return corner(w - r, r, -Math.PI / 2, t);
  t -= arc;
  if (t < h - 2 * r) return { x: w, y: r + t, nx: 1, ny: 0 };
  t -= h - 2 * r;
  if (t < arc) return corner(w - r, h - r, 0, t);
  t -= arc;
  if (t < w - 2 * r) return { x: w - r - t, y: h, nx: 0, ny: 1 };
  t -= w - 2 * r;
  if (t < arc) return corner(r, h - r, Math.PI / 2, t);
  t -= arc;
  if (t < h - 2 * r) return { x: 0, y: h - r - t, nx: -1, ny: 0 };
  return corner(r, r, Math.PI, t - (h - 2 * r));
}

/** Pinta la burbuja viva: la membrana con su color y, saliendo de su borde, las líneas de la onda. */
export function paintWaves(
  ctx: CanvasRenderingContext2D,
  { w, h, r, pad, color, level, t }: { w: number; h: number; r: number; pad: number; color: string; level: number; t: number },
): void {
  ctx.clearRect(0, 0, w + 2 * pad, h + 2 * pad);
  const total = perimeter(w, h, r);
  const gradient = ctx.createLinearGradient(0, 0, w + 2 * pad, h + 2 * pad);
  COLORS.forEach((c, i) => gradient.addColorStop(i / (COLORS.length - 1), c));
  const height = (pad - 1) * 0.47 * (0.35 + 0.65 * level);
  /** El contorno de la burbuja estirado: `grow` 1 es la membrana y cuanto más, más lejos llega la misma onda. */
  const trace = (grow: number, shift: number) => {
    ctx.beginPath();
    for (let d = 0; d < total; d += STEP) {
      const p = contour(w, h, r, d);
      const reach = height * swell(d / total, t - shift) * grow;
      const x = pad + p.x + p.nx * reach;
      const y = pad + p.y + p.ny * reach;
      if (d === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  };
  // La membrana: el cuerpo de la burbuja, con su color.
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);
  ctx.fillStyle = color;
  trace(1, 0);
  ctx.fill();
  ctx.strokeStyle = gradient;
  ctx.lineCap = "round";
  // Las ondas salen del borde: cada línea repite la forma un poco más lejos, más tenue y un instante después.
  for (let line = 0; line < LINES; line++) {
    const far = line / (LINES - 1);
    ctx.setLineDash(line % 2 ? [0.5, 3] : []);
    ctx.lineWidth = line === 0 ? 1.6 : line % 2 ? 1.5 : 0.7;
    ctx.globalAlpha = 1 - 0.7 * far;
    trace(1 + far * 1.15, far * 0.45);
    ctx.stroke();
  }
}

/**
 * Da vida a la burbuja mientras suena la nota: su borde ondula como una membrana (pintada con su mismo color) y de
 * ese borde salen las líneas de la onda. La altura sigue el volumen del audio en ese instante. Es solo adorno: no
 * recibe clics, y con «reducir movimiento» se queda quieta.
 */
export function VoiceWaves({ audio, wave }: { audio: RefObject<HTMLAudioElement | null>; wave: number[] | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    const host = el?.parentElement;
    const ctx = el?.getContext("2d");
    if (!el || !host || !ctx) return;
    const bubble = host.closest<HTMLElement>(".chat-bubble") ?? host;
    const style = getComputedStyle(bubble);
    const color = style.backgroundColor;
    const radius = parseFloat(style.borderTopLeftRadius) || 14;
    const list = bubble.closest<HTMLElement>(".chat-list");
    // La burbuja deja de pintar su fondo (lo pinta el lienzo, ondulando) sin moverse de sitio. Al parar, vuelve a como estaba.
    const before = { background: bubble.style.background, isolation: bubble.style.isolation, overflowX: list?.style.overflowX ?? "" };
    Object.assign(bubble.style, { background: "transparent", isolation: "isolate" });
    if (list) list.style.overflowX = "hidden";
    const w = bubble.offsetWidth;
    const h = bubble.offsetHeight;
    const r = Math.min(radius, h / 2, w / 2);
    const from = bubble.getBoundingClientRect();
    const at = host.getBoundingClientRect();
    const scale = window.devicePixelRatio || 1;
    el.width = (w + 2 * PAD) * scale;
    el.height = (h + 2 * PAD) * scale;
    Object.assign(el.style, { left: `${from.left - at.left - PAD}px`, top: `${from.top - at.top - PAD}px`, width: `${w + 2 * PAD}px`, height: `${h + 2 * PAD}px` });
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let level = 0.4;
    const draw = (ms: number) => {
      const a = audio.current;
      const length = a && Number.isFinite(a.duration) ? a.duration : 0;
      const loud = wave && a && length ? (wave[Math.min(wave.length - 1, Math.floor((a.currentTime / length) * wave.length))] ?? 0.4) : 0.55;
      level += (loud - level) * 0.15; // suaviza los saltos entre tramos
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      paintWaves(ctx, { w, h, r, pad: PAD, color, level, t: still ? 0 : ms / 1000 });
      if (!still) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      Object.assign(bubble.style, { background: before.background, isolation: before.isolation });
      if (list) list.style.overflowX = before.overflowX;
    };
  }, [audio, wave]);
  return <canvas ref={canvas} className="vn-waves" aria-hidden="true" />;
}
