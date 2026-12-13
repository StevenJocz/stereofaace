"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { postJson } from "@/ui/chat/chat-client";

export type Status = "online" | "busy" | "away";
export const STATUS_LABEL: Record<Status, string> = { online: "En línea", busy: "Ocupado", away: "Ausente" };
const IDLE_MS = 5 * 60_000;
const KEY = "sf-presence-status";

/**
 * Estado propio en la sala. Lo elegido (en línea, ocupado, ausente) se recuerda en este navegador. Tras 5 minutos
 * sin actividad el navegador avisa que estás inactivo y la lista te muestra como ausente; al volver, se quita solo.
 */
export function usePresenceStatus(room: string, enabled: boolean) {
  // El selector solo se pinta cuando ya hay sesión (en el navegador), así que leerlo aquí no desajusta la hidratación.
  const [status, setStatusState] = useState<Status>(() => {
    const saved = typeof window === "undefined" ? null : window.localStorage.getItem(KEY);
    return saved === "busy" || saved === "away" ? saved : "online";
  });
  const idle = useRef(false);

  const send = useCallback((body: Record<string, unknown>) => void postJson("/api/chat/status", { room, ...body }), [room]);

  useEffect(() => {
    if (!enabled) return;
    if (status !== "online") send({ status });
    let timer: ReturnType<typeof setTimeout> | undefined;
    let last = 0;
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        idle.current = true;
        send({ idle: true });
      }, IDLE_MS);
    };
    const activity = () => {
      const now = Date.now();
      if (idle.current) {
        idle.current = false;
        send({ idle: false });
      } else if (now - last < 1000) return; // no se reprograma el reloj en cada movimiento del ratón
      last = now;
      arm();
    };
    const events = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "focus"] as const;
    events.forEach((e) => window.addEventListener(e, activity, { passive: true }));
    const visible = () => document.visibilityState === "visible" && activity();
    document.addEventListener("visibilitychange", visible);
    arm();
    return () => {
      clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, activity));
      document.removeEventListener("visibilitychange", visible);
    };
    // Solo al entrar: los cambios posteriores los envía setStatus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, send]);

  const setStatus = (next: Status) => {
    setStatusState(next);
    window.localStorage.setItem(KEY, next);
    send({ status: next });
  };
  return { status, setStatus };
}

/** Selector propio (no el nativo): botón con el punto de color y un menú pequeño con las tres opciones. */
export function StatusPicker({ value, onChange }: { value: Status; onChange: (s: Status) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  return (
    <div className="salas-status-pick" ref={box} data-status={value}>
      <button type="button" className="salas-status-btn" aria-haspopup="menu" aria-expanded={open} aria-label={`Tu estado: ${STATUS_LABEL[value]}`} onClick={() => setOpen(!open)}>
        <span className="salas-status-dot" aria-hidden="true" />
        <span className="salas-status-text">{STATUS_LABEL[value]}</span>
        <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <ul className="salas-status-menu" role="menu">
          {(Object.keys(STATUS_LABEL) as Status[]).map((st) => (
            <li key={st} role="none">
              <button
                type="button"
                role="menuitemradio"
                aria-checked={st === value}
                data-status={st}
                onClick={() => {
                  onChange(st);
                  setOpen(false);
                }}
              >
                <span className="salas-status-dot" aria-hidden="true" />
                {STATUS_LABEL[st]}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
