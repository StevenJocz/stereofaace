"use client";

import { useCallback, useEffect, useState } from "react";
import type { CameraState } from "@/modules/chat/cameras";
import { postJson } from "@/ui/chat/chat-client";

const EMPTY: CameraState = { on: false, monitors: [], incoming: [], outgoing: [], watching: [], sharing: [] };

/** Estado de las solicitudes de cámara de esta cuenta en la sala; se actualiza cuando el servidor avisa (`tick`). */
export function useCameras(room: string, enabled: boolean, tick: number) {
  const [state, setState] = useState<CameraState>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    fetch(`/api/chat/cameras?room=${encodeURIComponent(room)}`, { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<CameraState>) : null))
      .then((d) => alive && d && setState(d))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [room, enabled, tick]);
  const act = useCallback(
    async (body: Record<string, string>) => {
      setError(null);
      const r = await postJson("/api/chat/cameras", { room, ...body });
      if (!r.ok) setError(r.error);
      return r.ok;
    },
    [room],
  );
  return { state, error, act };
}

/** Solo lo pendiente: solicitudes recibidas (aceptar o rechazar) y enviadas (cancelar). Al responderse desaparecen; los accesos activos se mostrarán con el video. */
export function CameraRequests({ cameras }: { cameras: ReturnType<typeof useCameras> }) {
  const { state, error, act } = cameras;
  if (!state.incoming.length && !state.outgoing.length && !state.monitors.length && !error) return null;
  return (
    <section className="salas-cams" aria-label="Solicitudes de cámara">
      {state.incoming.map((r) => (
        <div key={r.id} className="salas-cam-row" role="group" aria-label={`Solicitud de ${r.nickname}`}>
          <span className="min-w-0 flex-1">
            <b>{r.nickname}</b> quiere ver tu cámara
          </span>
          <button type="button" className="btn btn-accent !px-3 !py-1 !text-[0.66rem]" onClick={() => void act({ action: "accept", id: r.id })}>Aceptar</button>
          <button type="button" className="btn !px-3 !py-1 !text-[0.66rem]" onClick={() => void act({ action: "reject", id: r.id })}>Rechazar</button>
        </div>
      ))}
      {state.outgoing.map((r) => (
        <div key={r.id} className="salas-cam-row">
          <span className="min-w-0 flex-1 muted">Esperando a {r.nickname}</span>
          <button type="button" className="btn !px-3 !py-1 !text-[0.66rem]" onClick={() => void act({ action: "end", id: r.id })}>Cancelar</button>
        </div>
      ))}
      {state.monitors.map((r) => (
        <div key={r.id} className="salas-cam-row">
          <span className="min-w-0 flex-1 muted">{r.nickname} (moderación) está viendo tu cámara. Apágala para dejar de compartirla.</span>
        </div>
      ))}
      {error && <p role="alert" className="salas-error">{error}</p>}
    </section>
  );
}

const W = 240;
const H = 188;
type Pos = { x: number; y: number };

/**
 * Una ventana flotante y movible por cada cámara que aceptaron mostrarte (hasta 8). Todavía no hay video:
 * cada ventana lo dice, para no parecer una transmisión que no existe.
 */
export function FloatingCameras({ cameras }: { cameras: ReturnType<typeof useCameras> }) {
  const { state, act } = cameras;
  const [pos, setPos] = useState<Record<string, Pos>>({});
  const [top, setTop] = useState<string | null>(null);
  const spot = (i: number): Pos => {
    const w = typeof window === "undefined" ? 1200 : window.innerWidth;
    // A la izquierda del panel de personas (≈360px), para no tapar la lista.
    return { x: Math.max(8, w - W - 380 - (i % 4) * 28), y: 130 + i * 34 };
  };
  const clamp = (p: Pos): Pos => ({ x: Math.min(Math.max(0, p.x), window.innerWidth - W), y: Math.min(Math.max(0, p.y), window.innerHeight - 40) });
  const move = (id: string, p: Pos) => setPos((cur) => ({ ...cur, [id]: clamp(p) }));
  if (!state.watching.length) return null;
  return (
    <>
      {state.watching.map((r, i) => {
        const p = pos[r.id] ?? spot(i);
        return (
          <div key={r.id} className="salas-cam-win" role="dialog" aria-label={`Cámara de ${r.nickname}`} style={{ left: p.x, top: p.y, width: W, zIndex: top === r.id ? 60 : 50 }} onPointerDown={() => setTop(r.id)}>
            <div
              className="salas-cam-bar"
              tabIndex={0}
              aria-label={`Mover la ventana de ${r.nickname}. Usa las flechas del teclado.`}
              onPointerDown={(e) => {
                const start = { x: e.clientX - p.x, y: e.clientY - p.y };
                const el = e.currentTarget;
                el.setPointerCapture(e.pointerId);
                const onMove = (m: PointerEvent) => move(r.id, { x: m.clientX - start.x, y: m.clientY - start.y });
                const onUp = () => {
                  el.removeEventListener("pointermove", onMove);
                  el.removeEventListener("pointerup", onUp);
                };
                el.addEventListener("pointermove", onMove);
                el.addEventListener("pointerup", onUp);
              }}
              onKeyDown={(e) => {
                const d = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] }[e.key];
                if (!d) return;
                e.preventDefault();
                move(r.id, { x: p.x + d[0], y: p.y + d[1] });
              }}
            >
              <span className="salas-cam-name">{r.nickname}</span>
              <button type="button" aria-label={`Dejar de ver a ${r.nickname}`} onPointerDown={(e) => e.stopPropagation()} onClick={() => void act({ action: "end", id: r.id })}>
                ✕
              </button>
            </div>
            <div className="salas-cam-view" style={{ height: H - 32 }}>
              <span className="mono">Permiso concedido. El video aún no está conectado.</span>
            </div>
          </div>
        );
      })}
    </>
  );
}
