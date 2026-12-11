"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { Lobby } from "@/modules/chat/lobby";
import { ReportsSheet, useReports } from "./Reports";
import { Sheet } from "./Sheet";
import "./rooms.css";

const REFRESH_MS = 15_000;
const LobbyContext = createContext<Lobby | null>(null);
export const useLobby = () => useContext(LobbyContext);

/** Marco de las salas: riel, lista de salas con la gente conectada y, en móvil, navegación abajo. */
export function Shell({ children }: { children: React.ReactNode }) {
  const [lobby, setLobby] = useState<Lobby | null>(null);
  const [blockedOpen, setBlockedOpen] = useState(false);
  const [reportsOpen, setReportsOpen] = useState(false);
  const reports = useReports();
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
      {reports.list && (
        <button type="button" className="salas-nav" onClick={() => setReportsOpen(true)}>
          <span aria-hidden="true">⚑</span>
          Reportes{reports.list.length > 0 && ` (${reports.list.length})`}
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
        <div className="salas-main">{children}</div>
        <nav className="salas-bottom" aria-label="Salas">
          {nav}
        </nav>
      </div>
      {reportsOpen && reports.list && <ReportsSheet list={reports.list} reload={reports.reload} onClose={() => setReportsOpen(false)} />}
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
