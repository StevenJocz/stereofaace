import type { ReactNode } from "react";

/** Color e icono propios de cada sala. Las tres de origen tienen los suyos fijos; una sala nueva recibe uno estable según su slug. */
type Look = { color: string; icon: ReactNode };

const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const Svg = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true" {...stroke}>
    {children}
  </svg>
);

const ICONS: Record<string, ReactNode> = {
  people: (
    <Svg>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3 19c.6-3.2 3-5 6-5s5.4 1.8 6 5" />
      <path d="M16 5.3a3 3 0 0 1 0 5.6M18 14.4c1.7.6 2.7 2.1 3 4.6" />
    </Svg>
  ),
  bolt: (
    <Svg>
      <path d="M13 3 5 13.5h6L10 21l8-10.5h-6z" />
    </Svg>
  ),
  guitar: (
    <Svg>
      <path d="M9 18V6l10-2v12" />
      <circle cx="6.5" cy="18" r="2.5" />
      <circle cx="16.5" cy="16" r="2.5" />
    </Svg>
  ),
  headphones: (
    <Svg>
      <path d="M4 15v-3a8 8 0 0 1 16 0v3" />
      <rect x="3" y="14" width="4" height="6" rx="1.5" />
      <rect x="17" y="14" width="4" height="6" rx="1.5" />
    </Svg>
  ),
  vinyl: (
    <Svg>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3a9 9 0 0 1 9 9" opacity=".5" />
    </Svg>
  ),
  mic: (
    <Svg>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </Svg>
  ),
  star: (
    <Svg>
      <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.500l6.1-.9z" />
    </Svg>
  ),
};

const FIXED: Record<string, Look> = {
  general: { color: "#b6ff3c", icon: ICONS.people },
  electronica: { color: "#38bdf8", icon: ICONS.bolt },
  indie: { color: "#f472b6", icon: ICONS.guitar },
};
const POOL: Look[] = [
  { color: "#a78bfa", icon: ICONS.headphones },
  { color: "#fb923c", icon: ICONS.vinyl },
  { color: "#2dd4bf", icon: ICONS.mic },
  { color: "#facc15", icon: ICONS.star },
];

export function roomLook(slug: string): Look {
  const fixed = FIXED[slug];
  if (fixed) return fixed;
  let h = 0;
  for (const c of slug) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return POOL[h % POOL.length];
}

/** Icono redondeado de la sala, en su color. El tamaño lo da quien lo usa con `--room-icon`. */
export function RoomIcon({ slug }: { slug: string }) {
  const { color, icon } = roomLook(slug);
  return (
    <span className="salas-room-icon" style={{ ["--room" as string]: color }} aria-hidden="true">
      {icon}
    </span>
  );
}
