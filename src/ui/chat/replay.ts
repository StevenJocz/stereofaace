/**
 * Conversación de muestra que cada visitante ve aparecer de a un mensaje. Vive solo en su navegador: el tiempo que
 * lleva en la sala se guarda allí, así que al volver sigue donde iba. No crea mensajes en la base.
 */
import type { Person } from "@/modules/chat/presence";
import type { PublicMessage } from "@/modules/chat/service";

export type ReplayTurn = { at: number; nickname: string; body: string; role: PublicMessage["role"]; guest: boolean; avatarUrl?: string | null };
export type Replay = { version: string; turns: ReplayTurn[] };
/** `elapsed`: segundos con la sala a la vista. `times`: a qué hora apareció cada mensaje, en orden. */
export type ReplayState = { v: string; elapsed: number; times: number[] };

export function restore(raw: string | null, version: string): ReplayState {
  try {
    const s = JSON.parse(raw ?? "") as ReplayState;
    if (s.v === version && typeof s.elapsed === "number" && Array.isArray(s.times)) return s;
  } catch {
    /* sin nada guardado, o ilegible: se empieza */
  }
  return { v: version, elapsed: 0, times: [] };
}

export function advance(state: ReplayState, turns: ReplayTurn[], seconds: number, now: number): ReplayState {
  const elapsed = state.elapsed + seconds;
  const times = [...state.times];
  while (times.length < turns.length && turns[times.length].at <= elapsed) times.push(now);
  return { v: state.v, elapsed, times };
}

/**
 * Intercala los ya aparecidos entre los reales, por hora. Su identificador es una fracción sobre el del mensaje real
 * anterior: así la lista sigue en orden, y se reconocen porque no son enteros (no tienen ficha ni acciones).
 */
export function withReplay(real: PublicMessage[], turns: ReplayTurn[], times: number[]): PublicMessage[] {
  if (times.length === 0) return real;
  const out: PublicMessage[] = [];
  let r = 0;
  times.slice(0, turns.length).forEach((at, i) => {
    while (r < real.length && Date.parse(real[r].at) <= at) out.push(real[r++]);
    const turn = turns[i];
    out.push({ id: (r > 0 ? real[r - 1].id : 0) + (i + 1) / 1000, kind: "message", role: turn.role, nickname: turn.nickname, verified: false, body: turn.body, artist: null, note: null, gif: null, attachment: null, guest: turn.guest, style: null, at: new Date(at).toISOString(), mine: false });
  });
  return [...out, ...real.slice(r)];
}

/** Quienes hablan en la conversación, sumados a quienes de verdad están en la sala. */
export function withParticipants(people: Person[], turns: ReplayTurn[]): Person[] {
  const seen = new Set(people.map((p) => p.nickname));
  const extra: Person[] = [];
  for (const t of turns) {
    if (seen.has(t.nickname)) continue;
    seen.add(t.nickname);
    extra.push({ nickname: t.nickname, username: null, avatarUrl: t.avatarUrl ?? null, verified: false, role: t.role, camera: false, status: "online", ...(t.guest ? { guest: true } : {}) });
  }
  return [...people, ...extra];
}
