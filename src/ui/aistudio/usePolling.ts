"use client";

import { useEffect, useRef } from "react";

/** Llama a `fn` cada `ms` mientras la pestaña está visible; sin solapar llamadas y sin acumular errores. */
export function usePolling(fn: () => Promise<void>, ms: number): void {
  const ref = useRef(fn);
  useEffect(() => {
    ref.current = fn;
  });
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      if (!document.hidden) await ref.current().catch(() => undefined);
      if (!stop) timer = setTimeout(tick, ms);
    };
    void tick();
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
  }, [ms]);
}
