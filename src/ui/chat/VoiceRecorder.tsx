"use client";

import { useEffect, useRef, useState } from "react";

const MAX_SECONDS = 60;
const TYPES = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4"];

/** Graba una nota de voz (hasta 60 s), la deja escuchar y la entrega como archivo. */
export function VoiceRecorder({ busy, onSend, onCancel }: { busy: boolean; onSend: (audio: Blob) => void; onCancel: () => void }) {
  const [state, setState] = useState<"idle" | "recording" | "ready">("idle");
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [clip, setClip] = useState<{ blob: Blob; url: string } | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const release = () => {
    if (timer.current) clearInterval(timer.current);
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  };
  useEffect(() => () => release(), []);
  useEffect(() => () => { if (clip) URL.revokeObjectURL(clip.url); }, [clip]);

  const stop = () => {
    if (rec.current?.state === "recording") rec.current.stop();
  };

  const start = async () => {
    setError(null);
    const type = typeof MediaRecorder === "undefined" ? undefined : TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    if (!type) return setError("Tu navegador no puede grabar audio.");
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return setError("No hay permiso para usar el micrófono.");
    }
    const chunks: Blob[] = [];
    const r = new MediaRecorder(stream.current, { mimeType: type, audioBitsPerSecond: 32_000 });
    r.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data);
    r.onstop = () => {
      release();
      const blob = new Blob(chunks, { type: type.split(";")[0] });
      setClip({ blob, url: URL.createObjectURL(blob) });
      setState("ready");
    };
    rec.current = r;
    r.start();
    setSeconds(0);
    setState("recording");
    timer.current = setInterval(() => {
      setSeconds((s) => {
        if (s + 1 >= MAX_SECONDS) stop();
        return s + 1;
      });
    }, 1000);
  };

  return (
    <div className="chat-picker" role="group" aria-label="Nota de voz">
      {state === "idle" && (
        <p className="mono muted text-[0.62rem]">Pulsa grabar y habla (máximo {MAX_SECONDS} segundos).</p>
      )}
      {state === "recording" && (
        <p role="status" className="mono text-[0.7rem]">
          <span className="chat-rec-dot" aria-hidden="true" /> Grabando… {seconds}s / {MAX_SECONDS}s
        </p>
      )}
      {state === "ready" && clip && <audio controls src={clip.url} aria-label="Escucha tu nota antes de enviarla" />}
      {error && (
        <p role="alert" className="mono text-[0.68rem] text-[#ff8a8a]">
          {error}
        </p>
      )}
      <div className="flex items-center gap-2">
        {state === "idle" && (
          <button type="button" className="btn btn-accent !px-2.5 !py-1 !text-[0.62rem]" onClick={() => void start()}>
            ● Grabar
          </button>
        )}
        {state === "recording" && (
          <button type="button" className="btn btn-accent !px-2.5 !py-1 !text-[0.62rem]" onClick={stop}>
            ■ Detener
          </button>
        )}
        {state === "ready" && clip && (
          <>
            <button type="button" className="btn !px-2.5 !py-1 !text-[0.62rem]" onClick={() => { setClip(null); setState("idle"); }}>
              Grabar de nuevo
            </button>
            <button type="button" className="btn btn-accent !px-2.5 !py-1 !text-[0.62rem]" disabled={busy} onClick={() => onSend(clip.blob)}>
              {busy ? "Enviando…" : "Enviar nota"}
            </button>
          </>
        )}
        <span className="flex-1" />
        <button type="button" className="btn !px-2.5 !py-1 !text-[0.62rem]" onClick={() => { stop(); release(); onCancel(); }}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
