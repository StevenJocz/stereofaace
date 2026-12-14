"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { paintWaves } from "./VoiceWaves";

/**
 * La burbuja de audio del chat alrededor de un círculo (un disco) o una píldora (un botón). `pad` es cuánto se salen las ondas. Solo se dibuja
 * mientras está activa y en pantalla; con «reducir movimiento» se queda quieta. Es adorno: no recibe clics.
 */
export function Halo({ children, pad, active = true, color, className = "" }: { children: ReactNode; pad: number; active?: boolean; color?: string; className?: string }) {
  // Sin color propio usa el del panel, que cambia con el tema claro u oscuro.
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    const host = el?.parentElement;
    const ctx = el?.getContext("2d");
    if (!el || !host || !ctx) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let visible = false;
    const fill = color ?? (getComputedStyle(host).getPropertyValue("--panel").trim() || "#15161a");
    const draw = (ms: number) => {
      const w = host.offsetWidth;
      const h = host.offsetHeight;
      const scale = window.devicePixelRatio || 1;
      const width = Math.round((w + 2 * pad) * scale);
      const height = Math.round((h + 2 * pad) * scale);
      if (el.width !== width || el.height !== height) {
        el.width = width;
        el.height = height;
        Object.assign(el.style, { left: `${-pad}px`, top: `${-pad}px`, width: `${w + 2 * pad}px`, height: `${h + 2 * pad}px` });
      }
      const t = still ? 0 : ms / 1000;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      paintWaves(ctx, { w, h, r: Math.min(w, h) / 2, pad, color: fill, level: 0.55 + 0.35 * Math.sin(t * 1.3), t });
      if (!still && visible) frame = requestAnimationFrame(draw);
    };
    const seen = new IntersectionObserver((entries) => {
      visible = entries.some((e) => e.isIntersecting);
      cancelAnimationFrame(frame);
      if (visible) frame = requestAnimationFrame(draw);
    });
    seen.observe(host);
    return () => {
      seen.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [active, pad, color]);
  return (
    <div className={`halo ${className}`}>
      {active && <canvas ref={canvas} className="vn-waves" aria-hidden="true" />}
      {children}
    </div>
  );
}
