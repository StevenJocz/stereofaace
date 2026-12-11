"use client";

import { useCallback, useEffect, useState } from "react";
import type { MessageReport } from "@/modules/chat/reports";
import { postJson } from "@/ui/chat/chat-client";
import { Sheet } from "./Sheet";

/** Reportes abiertos de las salas que esa persona modera; `null` si no tiene permiso. */
export function useReports() {
  const [list, setList] = useState<MessageReport[] | null>(null);
  const load = useCallback(async () => {
    const r = await fetch("/api/rooms/reports", { cache: "no-store" }).catch(() => null);
    setList(r?.ok ? ((await r.json()) as { reports: MessageReport[] }).reports : null);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial desde el servidor
    void load();
    const t = setInterval(() => void load(), 30_000);
    return () => clearInterval(t);
  }, [load]);
  return { list, reload: load };
}

export function ReportsSheet({ list, reload, onClose }: { list: MessageReport[]; reload: () => Promise<void>; onClose: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const close = async (report: MessageReport, remove: boolean) => {
    setError(null);
    if (remove) {
      const d = await postJson("/api/chat/moderate", { action: "delete", messageId: report.messageId });
      if (!d.ok) return setError(d.error);
    }
    const r = await postJson("/api/rooms/reports", { close: report.id });
    if (!r.ok) return setError(r.error);
    await reload();
  };
  return (
    <Sheet label="Mensajes reportados" onClose={onClose}>
      <p className="mono muted">Reportes</p>
      {list.length === 0 && <p>No hay reportes pendientes.</p>}
      <ul className="salas-rows">
        {list.map((r) => (
          <li key={r.id}>
            <span className="min-w-0">
              <strong>{r.nickname}</strong> en {r.room}: {r.body ?? "(GIF)"}
              <span className="mono muted block">{r.reason}{r.detail ? ` · ${r.detail}` : ""}</span>
            </span>
            <span className="flex gap-2">
              <button type="button" className="underline" onClick={() => void close(r, true)}>Borrar</button>
              <button type="button" className="underline" onClick={() => void close(r, false)}>Descartar</button>
            </span>
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="salas-error">{error}</p>}
    </Sheet>
  );
}
