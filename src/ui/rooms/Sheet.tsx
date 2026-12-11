"use client";

import { useEffect, useRef } from "react";

/** Tarjeta flotante (abajo en móvil). Se cierra con Esc y devuelve el foco a quien la abrió. */
export function Sheet({ label, onClose, children, style }: { label: string; onClose: () => void; children: React.ReactNode; style?: { left: number; top: number } }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close.current();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      opener?.focus();
    };
  }, []);

  const box = useRef<HTMLDivElement>(null);
  // Un menú junto al clic se cierra al tocar fuera.
  useEffect(() => {
    if (!style) return;
    const away = (e: PointerEvent) => box.current && !box.current.contains(e.target as Node) && close.current();
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [style]);

  return (
    <div ref={box} className={style ? "salas-sheet salas-popover" : "salas-sheet"} role="dialog" aria-label={label} style={style ? { left: style.left, top: style.top, right: "auto", bottom: "auto" } : undefined}>
      <button ref={closeRef} type="button" className="btn-icon salas-sheet-close !size-8" onClick={onClose} aria-label="Cerrar">
        ✕
      </button>
      {children}
    </div>
  );
}
