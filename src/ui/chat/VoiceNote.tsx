"use client";

import { useEffect, useRef, useState } from "react";
import { VoiceWaves } from "./VoiceWaves";

const BARS = 36;
const SPEEDS = [1, 1.5, 2];

/** Volumen de cada tramo del audio, de 0.08 (silencio) a 1 (lo más fuerte de la nota). */
export function peaks(samples: Float32Array, bars: number): number[] {
  const size = Math.max(1, Math.floor(samples.length / bars));
  const raw = Array.from({ length: bars }, (_, i) => {
    let sum = 0;
    for (let j = i * size; j < (i + 1) * size && j < samples.length; j++) sum += Math.abs(samples[j]);
    return sum / size;
  });
  const top = Math.max(...raw);
  return raw.map((v) => Math.max(0.08, top ? v / top : 0));
}

export const clock = (seconds: number): string => {
  const s = Number.isFinite(seconds) ? Math.floor(seconds) : 0;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** Solo suena una nota a la vez. */
let playing: HTMLAudioElement | null = null;

/**
 * Nota de voz: botón, onda y tiempo. La onda se calcula del propio audio cuando la nota entra en pantalla; si el
 * navegador no puede leerlo, las barras quedan planas en vez de inventar una forma.
 */
export function VoiceNote({ src }: { src: string }) {
  const box = useRef<HTMLDivElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const [wave, setWave] = useState<number[] | null>(null);
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState(0);
  const [on, setOn] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    let alive = true;
    const seen = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      seen.disconnect();
      void (async () => {
        try {
          const data = await (await fetch(src)).arrayBuffer();
          const ctx = new AudioContext();
          try {
            const decoded = await ctx.decodeAudioData(data);
            if (!alive) return;
            setWave(peaks(decoded.getChannelData(0), BARS));
            // Las grabaciones del navegador no traen la duración en el archivo: se toma del audio ya leído.
            setDuration(decoded.duration);
          } finally {
            void ctx.close();
          }
        } catch {
          /* sin onda: el botón sigue funcionando */
        }
      })();
    });
    seen.observe(el);
    return () => {
      alive = false;
      seen.disconnect();
    };
  }, [src]);

  const total = duration;
  const done = total ? Math.min(1, time / total) : 0;

  const toggle = () => {
    const a = audio.current;
    if (!a) return;
    if (!a.paused) return a.pause();
    if (playing && playing !== a) playing.pause();
    playing = a;
    // Terminada la nota, el botón la vuelve a empezar (las grabaciones sin duración no siempre lo hacen solas).
    if (a.ended || (total && a.currentTime >= total - 0.15)) a.currentTime = 0;
    a.playbackRate = speed;
    setFailed(false);
    void a.play().catch(() => setFailed(true));
  };
  const faster = () => {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    setSpeed(next);
    if (audio.current) audio.current.playbackRate = next;
  };

  return (
    <div ref={box} className="vn" role="group" aria-label="Nota de voz">
      {on && <VoiceWaves audio={audio} wave={wave} />}
      <button type="button" className="vn-play" onClick={toggle} aria-label={on ? "Pausar nota de voz" : "Reproducir nota de voz"}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
          {on ? <path d="M7 5h4v14H7zM13 5h4v14h-4z" /> : <path d="M8 5v14l11-7z" />}
        </svg>
      </button>
      <div className="vn-body">
        <div className="vn-track">
          <div className="vn-wave" aria-hidden="true">
            {(wave ?? Array<number>(BARS).fill(0.15)).map((v, i) => (
              <i key={i} data-done={i / BARS < done || undefined} style={{ height: `${Math.round(v * 100)}%` }} />
            ))}
          </div>
          <input
            type="range"
            className="vn-seek"
            aria-label="Avance de la nota de voz"
            aria-valuetext={`${clock(time)} de ${clock(total)}`}
            min={0}
            max={1000}
            value={Math.round(done * 1000)}
            disabled={!total}
            onChange={(e) => {
              const at = (Number(e.target.value) / 1000) * total;
              setTime(at);
              if (audio.current) audio.current.currentTime = at;
            }}
          />
        </div>
        <span className="vn-meta mono">
          {failed ? <span role="alert">No se pudo reproducir</span> : <span>{clock(on || time ? time : total)}</span>}
          <button type="button" className="vn-speed" onClick={faster} aria-label={`Velocidad ${speed}×, cambiar`}>
            {speed}×
          </button>
        </span>
      </div>
      <audio
        ref={audio}
        preload="none"
        src={src}
        onPlay={() => setOn(true)}
        // Si no se pudo leer el audio para la onda, la duración la dice el propio reproductor (cuando la trae).
        onDurationChange={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d)) setDuration(d);
        }}
        onPause={() => setOn(false)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onEnded={() => {
          setOn(false);
          setTime(0);
        }}
      />
    </div>
  );
}
