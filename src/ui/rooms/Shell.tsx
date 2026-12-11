"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { Lobby } from "@/modules/chat/lobby";
import { Sheet } from "./Sheet";
import "./rooms.css";

const REFRESH_MS = 15_000;
const LobbyContext = createContext<Lobby | null>(null);
export const useLobby = () => useContext(LobbyContext);

/** Marco de las salas: riel, lista de salas con la gente conectada y, en móvil, navegación abajo. */
export function Shell({ children }: { children: React.ReactNode }) {
  const [lobby, setLobby] = useState<Lobby | null>(null);
  const [blockedOpen, setBlockedOpen] = useState(false);
  const path = usePathname();

  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const r = await fetch("/api/rooms/lobby", { cache: "no-store" });
        if (r.ok && alive) setLobby((await r.json()) as Lobby);
      } catch {
        /* sin red: se reintenta en el siguiente ciclo */
      }
    };
    void load();
    const t = setInterval(() => void load(), REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [path]);

  const nav = (
    <>
      <Link href="/salas" className="salas-nav" aria-current={path === "/salas" ? "page" : undefined}>
        <span aria-hidden="true">⌂</span>
        Inicio
      </Link>
      {lobby?.signedIn && (
        <button type="button" className="salas-nav" onClick={() => setBlockedOpen(true)}>
          <span aria-hidden="true">⊘</span>
          Bloqueados
        </button>
      )}
    </>
  );

  return (
    <LobbyContext.Provider value={lobby}>
      <div className="salas">
        <nav className="salas-rail" aria-label="Salas">
          {nav}
        </nav>
        <nav className="salas-list" aria-label="Lista de salas">
          <p className="mono muted">Salas</p>
          <ul>
            {lobby?.rooms.map((r) => (
              <li key={r.id}>
                <Link href={`/salas/${r.slug}`} aria-current={path === `/salas/${r.slug}` ? "page" : undefined}>
                  <span className="salas-freq">{r.frequency}</span>
                  <span className="truncate">{r.title}</span>
                  {r.online > 0 && <span className="mono muted" aria-label={`${r.online} en línea`}>{r.online}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="salas-main">{children}</div>
        <nav className="salas-bottom" aria-label="Salas">
          {nav}
        </nav>
      </div>
      {blockedOpen && <Blocked onClose={() => setBlockedOpen(false)} />}
    </LobbyContext.Provider>
  );
}

function Blocked({ onClose }: { onClose: () => void }) {
  const [list, setList] = useState<{ id: number; nickname: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/rooms/blocks", { cache: "no-store" }).catch(() => null);
    if (!r?.ok) return setError("No se pudo cargar la lista.");
    setList(((await r.json()) as { blocked: { id: number; nickname: string }[] }).blocked);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial desde el servidor
    void load();
  }, [load]);

  const unblock = async (id: number) => {
    const r = await fetch(`/api/rooms/blocks?id=${id}`, { method: "DELETE" }).catch(() => null);
    if (!r?.ok) return setError("No se pudo desbloquear.");
    await load();
  };

  return (
    <Sheet label="Personas bloqueadas" onClose={onClose}>
      <p className="mono muted">Bloqueados</p>
      {list?.length === 0 && <p>No has bloqueado a nadie.</p>}
      <ul className="salas-rows">
        {list?.map((b) => (
          <li key={b.id}>
            <span>{b.nickname}</span>
            <button type="button" className="btn !px-3 !py-1" onClick={() => void unblock(b.id)}>
              Desbloquear
            </button>
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="salas-error">{error}</p>}
    </Sheet>
  );
}
