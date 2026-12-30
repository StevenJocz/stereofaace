"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { PublicProgram } from "@/modules/schedule/public";
import { useRadio } from "./RadioProvider";
import { ProgramThumb, ScheduleModal } from "./ScheduleModal";
import { addDays, formatRange, splitOnAir, todayBogota } from "./schedule-view";

export type OnAirItem = { program: PublicProgram; startsAt: string; endsAt: string };

/**
 * Franja de la portada: qué programa suena ahora en StereoFace Radio y qué sigue. Llega dibujada desde el servidor
 * (`initial` y `initialNow`), así que no salta al cargar; después avanza sola cada minuto y se vuelve a pedir cada diez.
 */
export function OnAirNow({ initial, initialNow }: { initial: OnAirItem[]; initialNow: number }) {
  const radio = useRadio();
  const [items, setItems] = useState(initial);
  const [nowMs, setNowMs] = useState(initialNow);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    const tick = setInterval(() => setNowMs(Date.now()), 60_000);
    const reload = setInterval(() => {
      const today = todayBogota();
      // Desde ayer: un programa de madrugada puede haber empezado antes de medianoche.
      fetch(`/api/radio/schedule?from=${addDays(today, -1)}&to=${addDays(today, 1)}`)
        .then((r) => (r.ok ? (r.json() as Promise<{ items: OnAirItem[] }>) : Promise.reject(new Error(String(r.status)))))
        .then((d) => alive && setItems(d.items))
        .catch(() => undefined); // se conserva lo último que se cargó
    }, 600_000);
    return () => {
      alive = false;
      clearInterval(tick);
      clearInterval(reload);
    };
  }, []);

  const { current, next } = splitOnAir(items, nowMs, 3);
  const playing = radio.status === "playing" || radio.status === "loading" || radio.status === "reconnecting";
  const canPlay = radio.loaded && radio.stations.length > 0;

  return (
    <section aria-labelledby="al-aire" className="wrap mt-8">
      <div className="grid gap-5 rounded-[14px] border border-line bg-panel p-4 md:p-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-center">
        <div className="flex min-w-0 items-center gap-4">
          {current && <ProgramThumb p={current.program} size="size-20 md:size-24" />}
          <div className="min-w-0">
            <h2 id="al-aire" className="mono flex items-center gap-2 text-accent-ink">
              <span aria-hidden="true" className="live-dot" />
              Al aire ahora
            </h2>
            {current ? (
              <>
                <p className="display-up mt-1 text-[1.35rem] leading-tight md:text-[1.6rem]">
                  <Link href={`/programas/${current.program.slug}`} className="hover:text-accent-ink">
                    {current.program.name}
                  </Link>
                </p>
                <p className="mono muted mt-1">
                  {formatRange(current.startsAt, current.endsAt)}
                  {current.program.hosts ? ` · Con ${current.program.hosts}` : ""}
                </p>
              </>
            ) : (
              <p className="display-up mt-1 text-[1.35rem] leading-tight">Música sin parar</p>
            )}
            <button type="button" className="btn btn-accent mt-3 !py-2" onClick={radio.toggle} disabled={!canPlay} aria-pressed={playing}>
              {playing ? "Pausar" : "Escuchar"}
            </button>
          </div>
        </div>

        <div className="min-w-0 border-t border-line pt-4 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="mono">Lo que sigue</h3>
            <button type="button" className="mono muted hover:text-accent-ink" onClick={() => setOpen(true)}>
              Ver programación →
            </button>
          </div>
          {next.length === 0 ? (
            <p className="muted mt-3 text-[0.9rem]">No hay más programas en la parrilla por ahora.</p>
          ) : (
            <ul className="mt-3 grid gap-3 sm:grid-cols-3">
              {next.map((it) => (
                <li key={`${it.program.slug}-${it.startsAt}`} className="flex min-w-0 items-center gap-3">
                  <ProgramThumb p={it.program} size="size-12" />
                  <span className="min-w-0">
                    <span className="mono block text-accent-ink">{formatRange(it.startsAt, it.endsAt)}</span>
                    <Link href={`/programas/${it.program.slug}`} className="block font-bold leading-tight hover:text-accent-ink">
                      {it.program.name}
                    </Link>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <ScheduleModal open={open} onClose={() => setOpen(false)} />
    </section>
  );
}
