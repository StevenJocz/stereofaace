"use client";

import { useState } from "react";
import type { PublicMessage } from "@/modules/chat/service";
import type { Sanctioned } from "@/modules/chat/moderation";
import { postJson, type Me } from "./chat-client";

export const ROLE_LABEL = { admin: "Admin", boss: "Jefe", moderator: "Mod", speaker: "Altavoz" } as const;
const APPOINT = { boss: "jefe", moderator: "moderador", speaker: "altavoz" } as const;

const moderate = (body: Record<string, unknown>) => postJson<{ ok: boolean }>("/api/chat/moderate", body);

/** Acciones sobre un mensaje, para quien modera. El servidor vuelve a comprobar cada permiso. */
export function MessageMenu({ message, me }: { message: PublicMessage; me: Me }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (body: Record<string, unknown>) => {
    setError(null);
    const r = await moderate({ ...body, messageId: message.id });
    if (r.ok) setOpen(false);
    else setError(r.error);
  };
  const item = (label: string, body: Record<string, unknown>, confirm?: string) => (
    <button key={label} type="button" onClick={() => (!confirm || window.confirm(confirm)) && void run(body)}>
      {label}
    </button>
  );

  return (
    <div className="chat-menu">
      <button type="button" className="chat-menu-toggle" aria-expanded={open} aria-label={`Opciones sobre el mensaje de ${message.nickname}`} onClick={() => setOpen(!open)}>
        ⋯
      </button>
      {open && (
        <div className="chat-menu-list" role="group" aria-label="Moderación">
          {me.canModerate && item("Borrar", { action: "delete" })}
          {!message.mine && (
            <>
              {me.canModerate && (
                <>
              {item("Silenciar 10 min", { action: "mute", minutes: 10 })}
              {item("Silenciar 1 h", { action: "mute", minutes: 60 })}
              {item("Silenciar 24 h", { action: "mute", minutes: 1440 })}
              {item("Expulsar", { action: "ban" }, `¿Expulsar a ${message.nickname} del chat? No podrá escribir hasta que lo readmitan.`)}
              {me.role === "admin" && item("Expulsar de todas las salas", { action: "ban", everywhere: true }, `¿Expulsar a ${message.nickname} de todas las salas?`)}
                </>
              )}
              {me.assignable.map((role) => item(`Hacer ${APPOINT[role]}`, { action: "role", role }, `¿Nombrar ${APPOINT[role]} a ${message.nickname} en esta sala?`))}
              {me.assignable.length > 0 && item("Quitar rango", { action: "role", role: null })}
            </>
          )}
          {error && (
            <p role="alert" className="chat-menu-error">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** Barra de moderación: modo «solo altavoces» y personas sancionadas. */
export function ModBar({ speakersOnly, room = "general" }: { speakersOnly: boolean; room?: string }) {
  const [people, setPeople] = useState<Sanctioned[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    const r = await fetch(`/api/chat/moderate?room=${encodeURIComponent(room)}`, { cache: "no-store" }).catch(() => null);
    if (!r?.ok) return setError("No se pudo cargar la lista.");
    setPeople(((await r.json()) as { people: Sanctioned[] }).people);
  };
  const readmit = async (p: Sanctioned) => {
    setError(null);
    for (const action of [p.banned ? "unban" : null, p.mutedUntil ? "unmute" : null]) {
      if (!action) continue;
      const r = await moderate({ action, userId: p.userId, room });
      if (!r.ok) return setError(r.error);
    }
    await load();
  };

  return (
    <div className="chat-modbar">
      <div className="flex items-center justify-between gap-2">
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={speakersOnly}
            onChange={async (e) => {
              const r = await moderate({ action: "speakersOnly", value: e.target.checked, room });
              setError(r.ok ? null : r.error);
            }}
          />
          Solo altavoces
        </label>
        <button type="button" className="underline" aria-expanded={people !== null} onClick={() => (people ? setPeople(null) : void load())}>
          Sancionados
        </button>
      </div>
      {people && (
        <ul className="chat-sanctioned">
          {people.length === 0 && <li>No hay nadie sancionado.</li>}
          {people.map((p) => (
            <li key={p.userId}>
              <span>
                {p.nickname} · {p.banned ? "expulsado" : "silenciado"}
              </span>
              <button type="button" className="underline" onClick={() => void readmit(p)}>
                Readmitir
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="chat-menu-error">
          {error}
        </p>
      )}
    </div>
  );
}
