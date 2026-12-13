import { useSyncExternalStore } from "react";

/** El mismo corte que oculta el panel derecho en rooms.css. */
const QUERY = "(max-width: 1000px)";

const subscribe = (onChange: () => void) => {
  const media = window.matchMedia(QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
};

export const useNarrow = () => useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches, () => false);
