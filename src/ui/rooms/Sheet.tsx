"use client";

import { useEffect, useRef } from "react";

/** Tarjeta flotante (abajo en móvil). Se cierra con Esc y devuelve el foco a quien la abrió. */
export function Sheet({ label, onClose, children }: { label: string; onClose: () => void; children: React.ReactNode }) {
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

  return (
    <div className="salas-sheet" role="dialog" aria-label={label}>
      <button ref={closeRef} type="button" className="btn-icon salas-sheet-close !size-8" onClick={onClose} aria-label="Cerrar">
        ✕
      </button>
      {children}
    </div>
  );
}
