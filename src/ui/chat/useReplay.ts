"use client";

import { useEffect, useState } from "react";
import { advance, restore, type Replay } from "./replay";

/** Hora en que apareció cada mensaje de muestra; avanza de a un segundo mientras la sala está a la vista. */
export function useReplay(room: string, replay: Replay | null): number[] {
  const [shown, setShown] = useState<{ key: string; times: number[] }>({ key: "", times: [] });
  const key = replay ? `${room}:${replay.version}` : "";

  useEffect(() => {
    if (!replay) return;
    const store = `sf-replay:${room}`;
    let state = restore(window.localStorage.getItem(store), replay.version);
    const step = (seconds: number) => {
      state = advance(state, replay.turns, seconds, Date.now());
      try {
        window.localStorage.setItem(store, JSON.stringify(state));
      } catch {
        /* sin almacenamiento: se ve igual, sin recordar */
      }
      setShown((cur) => (cur.key === key && cur.times.length === state.times.length ? cur : { key, times: state.times }));
    };
    const first = setTimeout(() => step(0), 0);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") step(1);
    }, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [room, replay, key]);

  return replay && shown.key === key ? shown.times : [];
}
