"use client";

import { useEffect, useState } from "react";

/** Devuelve `value` solo después de que deje de cambiar durante `ms` (para no recalcular audio en cada pixel del control). */
export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}
