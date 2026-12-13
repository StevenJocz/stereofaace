"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { LocalVideoTrack, Room as LkRoom } from "livekit-client";
import type { CameraState } from "@/modules/chat/cameras";
import { postJson } from "@/ui/chat/chat-client";

const EMPTY: CameraState = { on: false, monitors: [], incoming: [], outgoing: [], watching: [], sharing: [] };

/** Estado de las solicitudes de cámara de esta cuenta en la sala; se actualiza cuando el servidor avisa (`tick`). */
export function useCameras(room: string, enabled: boolean, tick: number) {
  const [state, setState] = useState<CameraState>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [asked, setAsked] = useState(0);
  const reload = useCallback(() => setAsked((n) => n + 1), []);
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
  }, [room, enabled, tick, asked]);
  const act = useCallback(
    async (body: Record<string, string>) => {
      setError(null);
      const r = await postJson("/api/chat/cameras", { room, ...body });
      if (!r.ok) setError(r.error);
      return r.ok;
    },
    [room],
  );
  return { state, error, act, fail: setError, reload };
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

/** Cuánto hay que correr algo que ocupa de `left` a `right` para que quede dentro, con 8 px de margen. */
export const intoView = (left: number, right: number, width: number) => (right > width - 8 ? width - 8 - right : left < 8 ? 8 - left : 0);

const keepInView = (el: HTMLDivElement | null) => {
  if (!el) return;
  const { left, right } = el.getBoundingClientRect();
  const shift = intoView(left, right, window.innerWidth);
  if (shift) el.style.marginLeft = `${shift}px`;
};

/** Las personas que ven mi cámara ahora, con el botón para quitarlas. La moderación no se puede quitar: solo apagando. */
export function ViewersMenu({ sharing, monitors, onRemove }: { sharing: CameraState["sharing"]; monitors: CameraState["monitors"]; onRemove: (id: string) => void }) {
  const staff = new Set(monitors.map((m) => m.id));
  return (
    <div ref={keepInView} className="salas-eye-menu" role="group" aria-label="Quienes te ven">
      {!sharing.length && <p className="muted">Nadie te está viendo.</p>}
      {sharing.map((r) => (
        <div key={r.id} className="salas-eye-row">
          <span className="min-w-0 flex-1 truncate">{r.nickname}</span>
          {staff.has(r.id) ? (
            <span className="muted">Moderación</span>
          ) : (
            <button type="button" className="btn !px-2 !py-0.5 !text-[0.62rem]" aria-label={`Quitar a ${r.nickname}`} onClick={() => onRemove(r.id)}>
              Quitar
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

/** El ojo de mi ventana: cuántas personas me ven y, al tocarlo, quiénes son. */
function Viewers({ cameras }: { cameras: Omit<ReturnType<typeof useCameras>, "reload"> & { reload?: () => void } }) {
  const { state, act, reload } = cameras;
  const [open, setOpen] = useState(false);
  return (
    // Los toques aquí no deben arrastrar la ventana.
    <span className="salas-eye" onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => (e.stopPropagation(), e.key === "Escape" && setOpen(false))}>
      <button
        type="button"
        className="salas-eye-btn"
        aria-label={`Quién te está viendo: ${state.sharing.length}`}
        aria-expanded={open}
        onClick={() => {
          if (!open) reload?.(); // quien salió de la sala no avisa: se pregunta al abrir
          setOpen(!open);
        }}
      >
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
        <span className="mono">{state.sharing.length}</span>
      </button>
      {open && <ViewersMenu sharing={state.sharing} monitors={state.monitors} onRemove={(id) => void act({ action: "end", id })} />}
    </span>
  );
}

const W = 240;
const H = 188;
type Pos = { x: number; y: number };

/**
 * Una ventana flotante y movible por cada cámara que aceptaron mostrarte (hasta 8). El video llega por LiveKit;
 * si no está disponible, la ventana lo dice en vez de fingir una imagen.
 */
export function FloatingCameras({ cameras, room, selfTrack }: { cameras: Omit<ReturnType<typeof useCameras>, "reload"> & { reload?: () => void }; room: string; /** Mi propia imagen, tal como se está transmitiendo. */ selfTrack: LocalVideoTrack | null }) {
  const { state, act } = cameras;
  const [pos, setPos] = useState<Record<string, Pos>>({});
  const [top, setTop] = useState<string | null>(null);
  // En pantallas angostas las ventanas son más pequeñas y se acomodan en dos columnas.
  const narrow = typeof window !== "undefined" && window.innerWidth < 700;
  const width = narrow ? Math.floor((window.innerWidth - 24) / 2) : W;
  const viewH = narrow ? 96 : H - 32;
  const spot = (i: number): Pos => {
    if (narrow) return { x: 8 + (i % 2) * (width + 8), y: 150 + Math.floor(i / 2) * (viewH + 32 + 8) };
    const w = typeof window === "undefined" ? 1200 : window.innerWidth;
    // A la izquierda del panel de personas (≈360px), para no tapar la lista.
    return { x: Math.max(8, w - W - 380 - (i % 4) * 28), y: 130 + i * 34 };
  };
  const clamp = (p: Pos): Pos => ({ x: Math.min(Math.max(0, p.x), window.innerWidth - width), y: Math.min(Math.max(0, p.y), window.innerHeight - 40) });
  const move = (id: string, p: Pos) => setPos((cur) => ({ ...cur, [id]: clamp(p) }));
  const windows = [
    ...(state.on ? [{ id: "yo", name: "Tu cámara", label: "Tu cámara", close: "Apagar tu cámara", move: "Mover tu ventana", body: <SelfVideo track={selfTrack} />, end: () => void act({ action: "off" }) }] : []),
    ...state.watching.map((r) => ({ id: r.id, name: r.nickname, label: `Cámara de ${r.nickname}`, close: `Dejar de ver a ${r.nickname}`, move: `Mover la ventana de ${r.nickname}`, body: <CameraVideo room={room} requestId={r.id} />, end: () => void act({ action: "end", id: r.id }) })),
  ];
  if (!windows.length) return null;
  return (
    <>
      {windows.map((r, i) => {
        const p = pos[r.id] ?? spot(i);
        return (
          <div key={r.id} className="salas-cam-win" role="dialog" aria-label={r.label} style={{ left: p.x, top: p.y, width, zIndex: top === r.id ? 60 : 50 }} onPointerDown={() => setTop(r.id)}>
            <div
              className="salas-cam-bar"
              tabIndex={0}
              aria-label={`${r.move}. Usa las flechas del teclado.`}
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
              <span className="salas-cam-name">{r.name}</span>
              {r.id === "yo" && <Viewers cameras={cameras} />}
              <button type="button" aria-label={r.close} onPointerDown={(e) => e.stopPropagation()} onClick={r.end}>
                ✕
              </button>
            </div>
            <div className="salas-cam-view" style={{ height: viewH }}>
              {r.body}
            </div>
          </div>
        );
      })}
    </>
  );
}

/** Mi propia imagen, en espejo como en cualquier videollamada. */
function SelfVideo({ track }: { track: LocalVideoTrack | null }) {
  const box = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el || !track) return;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [track]);
  return (
    <>
      <video ref={box} className="salas-cam-video salas-cam-self" data-live={Boolean(track)} autoPlay playsInline muted />
      {!track && (
        <span className="mono salas-cam-msg" role="status">
          Abriendo tu cámara…
        </span>
      )}
    </>
  );
}

type Token = { url: string; token: string };
const tokenFor = async (room: string, body: Record<string, string>): Promise<{ ok: true; data: Token } | { ok: false; error: string }> => {
  const r = await postJson<Token>("/api/chat/cameras", { room, action: "token", ...body });
  return r.ok ? { ok: true, data: r.data } : { ok: false, error: r.error };
};

/** Apaga la cámara y después muestra por qué (en ese orden: cada acción limpia el aviso anterior). */
export async function turnOffWithReason(act: (b: Record<string, string>) => Promise<boolean>, fail: (m: string) => void, reason: string): Promise<void> {
  await act({ action: "off" });
  fail(reason);
}

/** Publica la propia cámara en LiveKit mientras esté encendida en la sala; si no se puede, la apaga y avisa. */
export function usePublishCamera(room: string, on: boolean, act: (b: Record<string, string>) => Promise<boolean>, fail: (m: string) => void) {
  const lk = useRef<LkRoom | null>(null);
  const [track, setTrack] = useState<LocalVideoTrack | null>(null);
  useEffect(() => {
    if (!on) return;
    let alive = true;
    (async () => {
      const t = await tokenFor(room, { mode: "publish" });
      if (!alive) return;
      if (!t.ok) {
        void turnOffWithReason(act, fail, t.error);
        return;
      }
      try {
        const { Room } = await import("livekit-client");
        const r = new Room();
        lk.current = r;
        await r.connect(t.data.url, t.data.token);
        if (!alive) return void r.disconnect();
        const published = await r.localParticipant.setCameraEnabled(true); // aquí el navegador pide permiso de cámara; sin micrófono
        if (alive) setTrack((published?.videoTrack as LocalVideoTrack | undefined) ?? null);
      } catch {
        if (!alive) return;
        void turnOffWithReason(act, fail, "No se pudo abrir tu cámara. Revisa el permiso del navegador.");
      }
    })();
    return () => {
      alive = false;
      void lk.current?.disconnect(true);
      lk.current = null;
      setTrack(null);
    };
  }, [room, on, act, fail]);
  return track;
}

type View = "conectando" | "en-vivo" | "error";

/** Video de una cámara concedida. Se conecta con un token de solo ver y se desconecta al cerrar la ventana. */
function CameraVideo({ room, requestId }: { room: string; requestId: string }) {
  const box = useRef<HTMLVideoElement>(null);
  const [view, setView] = useState<View>("conectando");
  const [msg, setMsg] = useState("Conectando…");
  useEffect(() => {
    let alive = true;
    let lk: LkRoom | null = null;
    const fail = (m: string) => {
      if (!alive) return;
      setView("error");
      setMsg(m);
    };
    (async () => {
      const t = await tokenFor(room, { mode: "watch", id: requestId });
      if (!alive) return;
      if (!t.ok) return fail(t.error);
      try {
        const { Room, RoomEvent, Track } = await import("livekit-client");
        lk = new Room();
        lk.on(RoomEvent.TrackSubscribed, (track) => {
          if (track.kind !== Track.Kind.Video || !box.current) return;
          track.attach(box.current);
          if (alive) setView("en-vivo");
        });
        lk.on(RoomEvent.TrackUnsubscribed, () => alive && (setView("conectando"), setMsg("Sin señal")));
        lk.on(RoomEvent.Disconnected, () => fail("Se cortó la conexión de esta cámara."));
        await lk.connect(t.data.url, t.data.token);
        if (!alive) lk.disconnect();
        else setMsg("Esperando la imagen…");
      } catch {
        fail("No se pudo conectar con la cámara.");
      }
    })();
    return () => {
      alive = false;
      void lk?.disconnect();
    };
  }, [room, requestId]);
  return (
    <>
      <video ref={box} className="salas-cam-video" data-live={view === "en-vivo"} autoPlay playsInline muted />
      {view !== "en-vivo" && (
        <span className="mono salas-cam-msg" role={view === "error" ? "alert" : "status"}>
          {msg}
        </span>
      )}
    </>
  );
}
