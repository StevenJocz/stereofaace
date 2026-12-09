"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { fmtDuration } from "./api";

const BARS = 160;

/** El audio que suena ahora en toda la página: al reproducir otro, este se pausa (solo suena uno a la vez). */
let nowPlaying: HTMLAudioElement | null = null;

/** Máximos por tramo del audio decodificado: es la forma de onda real, no un dibujo decorativo. */
function computePeaks(buffer: AudioBuffer): number[] {
  const data = buffer.getChannelData(0);
  const size = Math.max(1, Math.floor(data.length / BARS));
  const peaks: number[] = [];
  for (let i = 0; i < BARS; i++) {
    let max = 0;
    const end = Math.min(data.length, (i + 1) * size);
    for (let j = i * size; j < end; j++) max = Math.max(max, Math.abs(data[j]!));
    peaks.push(max);
  }
  const top = Math.max(...peaks, 0.001);
  return peaks.map((p) => p / top);
}

export function AudioClip({ src, title }: { src: string; title: string }) {
  const audio = useRef<HTMLAudioElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [peaks, setPeaks] = useState<number[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    const el = audio.current;
    return () => {
      if (el && nowPlaying === el) nowPlaying = null; // al desmontar, que no quede una referencia colgada
    };
  }, []);

  useEffect(() => {
    const ctl = new AbortController();
    (async () => {
      try {
        const res = await fetch(src, { signal: ctl.signal });
        if (!res.ok) throw new Error(String(res.status));
        const ctx = new AudioContext();
        const decoded = await ctx.decodeAudioData(await res.arrayBuffer());
        void ctx.close();
        setPeaks(computePeaks(decoded));
        setDuration(decoded.duration);
      } catch {
        if (!ctl.signal.aborted) setFailed(true);
      }
    })();
    return () => ctl.abort();
  }, [src]);

  const progress = duration > 0 ? time / duration : 0;

  useEffect(() => {
    const c = canvas.current;
    if (!c || !peaks) return;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth * dpr;
    const h = c.clientHeight * dpr;
    if (c.width !== w) c.width = w;
    if (c.height !== h) c.height = h;
    const g = c.getContext("2d");
    if (!g) return;
    const css = getComputedStyle(document.documentElement);
    const accent = css.getPropertyValue("--accent").trim() || "#c6ff00";
    const dim = css.getPropertyValue("--muted").trim() || "#9a9b95";
    g.clearRect(0, 0, w, h);
    const slot = w / BARS;
    peaks.forEach((p, i) => {
      const bar = Math.max(2 * dpr, p * h * 0.92);
      g.fillStyle = i / BARS <= progress ? accent : dim;
      g.globalAlpha = i / BARS <= progress ? 1 : 0.55;
      g.fillRect(i * slot + slot * 0.18, (h - bar) / 2, slot * 0.64, bar);
    });
  }, [peaks, progress]);

  const seek = useCallback(
    (ratio: number) => {
      const a = audio.current;
      if (a && duration > 0) a.currentTime = Math.min(Math.max(ratio, 0), 1) * duration;
    },
    [duration],
  );

  const toggle = () => {
    const a = audio.current;
    if (!a) return;
    if (a.paused) a.play().catch(() => setPlaying(false));
    else a.pause();
  };

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 sm:flex-nowrap">
      <audio
        ref={audio}
        src={src}
        preload="metadata"
        onPlay={(e) => {
          if (nowPlaying && nowPlaying !== e.currentTarget) nowPlaying.pause();
          nowPlaying = e.currentTarget;
          setPlaying(true);
        }}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          nowPlaying = null;
        }}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && setDuration(e.currentTarget.duration)}
      />
      <button type="button" className="btn btn-accent !px-3" onClick={toggle} aria-label={`${playing ? "Pausar" : "Reproducir"}: ${title}`} aria-pressed={playing}>
        {playing ? "❚❚" : "▶"}
      </button>
      <div
        className="relative h-12 min-w-0 flex-1 basis-40 cursor-pointer"
        role="slider"
        tabIndex={0}
        aria-label={`Posición de ${title}`}
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(time)}
        aria-valuetext={`${fmtDuration(time)} de ${fmtDuration(duration)}`}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          seek((e.clientX - r.left) / r.width);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") seek((time + 2) / duration);
          else if (e.key === "ArrowLeft") seek((time - 2) / duration);
          else if (e.key === " ") {
            e.preventDefault();
            toggle();
          }
        }}
      >
        {failed ? (
          <p className="mono muted absolute inset-0 flex items-center">Sin forma de onda (el audio sí se puede reproducir)</p>
        ) : peaks ? (
          <canvas ref={canvas} className="h-full w-full" aria-hidden="true" />
        ) : (
          <div className="h-full w-full animate-pulse bg-[var(--panel-2)]" aria-hidden="true" />
        )}
      </div>
      <span className="mono muted order-last w-full whitespace-nowrap text-right tabular-nums sm:order-none sm:w-32 sm:shrink-0">
        {fmtDuration(time)} / {fmtDuration(duration)}
      </span>
    </div>
  );
}
