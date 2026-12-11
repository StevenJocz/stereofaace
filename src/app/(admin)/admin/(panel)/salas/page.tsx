import Link from "next/link";
import { getDb } from "@/lib/db";
import { requirePermission } from "@/lib/auth/session";
import { listTeam } from "@/modules/chat/moderation";
import { listMessageReports } from "@/modules/chat/reports";
import { listRooms } from "@/modules/chat/rooms";
import { PageHead } from "@/ui/admin/fields";
import { AppointForm, RoomForm } from "@/ui/admin/RoomForms";
import { RowAction } from "@/ui/admin/RowAction";
import { archiveRoomAction, moveRoomAction, reportAction, teamAction } from "./actions";

const RANK = { boss: "Jefe", moderator: "Moderador", speaker: "Altavoz" } as const;
const GENERAL = "general";

export default async function RoomsAdminPage() {
  const user = await requirePermission("room:manage");
  const db = await getDb();
  const [rooms, reports] = await Promise.all([listRooms(db, { signedIn: true, includeArchived: true }), listMessageReports(db, user)]);
  const teams = await Promise.all(rooms.map((r) => listTeam(db, user, r.id)));
  return (
    <>
      <PageHead eyebrow="Audiencia" title="Salas de chat" />
      <p className="mt-3 max-w-[70ch] text-muted">Crea salas y nombra a su equipo. Cada sala admite hasta 3 jefes, que nombran a sus moderadores y altavoces. El chat se enciende o apaga desde el estudio.</p>

      <section className="mt-10" aria-labelledby="reportes-h">
        <h2 id="reportes-h" className="display t-s">Mensajes reportados ({reports.length})</h2>
        {reports.length === 0 ? (
          <p className="mt-3 text-muted">No hay reportes pendientes.</p>
        ) : (
          <ul className="mt-4 grid gap-2">
            {reports.map((r) => (
              <li key={r.id} className="panel flex flex-wrap items-center justify-between gap-3 p-3">
                <span className="min-w-0">
                  <strong>{r.nickname}</strong> en {r.room}: {r.body ?? "(GIF)"}
                  <span className="mono muted block text-[0.72rem]">{r.reason}{r.detail ? ` · ${r.detail}` : ""}</span>
                </span>
                <span className="flex flex-wrap gap-2">
                  <RowAction action={reportAction} fields={{ id: r.id, message: String(r.messageId) }} label="Borrar mensaje" />
                  <RowAction action={reportAction} fields={{ id: r.id }} label="Descartar" />
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-12" aria-labelledby="salas-h">
        <h2 id="salas-h" className="display t-s">Salas ({rooms.length})</h2>
        <ul className="mt-4 grid gap-3">
          {rooms.map((room, i) => (
            <li key={room.id} className="panel p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span>
                  <span className="mono text-accent-ink">{room.frequency}</span>{" "}
                  <Link href={`/salas/${room.slug}`} className="font-bold hover:text-accent-ink">{room.title}</Link>
                  {room.archived && <span className="badge ml-2">Archivada</span>}
                  {!room.publicRead && <span className="badge ml-2">Solo con cuenta</span>}
                </span>
                <span className="flex flex-wrap gap-2">
                  {i > 0 && <RowAction action={moveRoomAction} fields={{ id: room.id, value: "-1" }} label="↑" ariaLabel={`Subir ${room.title}`} />}
                  {i < rooms.length - 1 && <RowAction action={moveRoomAction} fields={{ id: room.id, value: "1" }} label="↓" ariaLabel={`Bajar ${room.title}`} />}
                  {room.slug !== GENERAL && <RowAction action={archiveRoomAction} fields={{ id: room.id, value: room.archived ? "0" : "1" }} label={room.archived ? "Recuperar" : "Archivar"} />}
                </span>
              </div>
              <details className="mt-3">
                <summary className="cursor-pointer">Equipo ({teams[i].length})</summary>
                <ul className="mt-3 grid gap-1.5">
                  {teams[i].map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-line px-3 py-1.5">
                      <span>{p.nickname} {p.username && <span className="mono muted">@{p.username}</span>} · {RANK[p.role]}</span>
                      <RowAction action={teamAction} fields={{ id: room.id, userId: p.id }} label="Quitar rango" />
                    </li>
                  ))}
                </ul>
                <div className="mt-3"><AppointForm roomId={room.id} /></div>
              </details>
              <details className="mt-3">
                <summary className="cursor-pointer">Editar datos</summary>
                <div className="mt-3"><RoomForm room={room} /></div>
              </details>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-12" aria-labelledby="nueva-h">
        <h2 id="nueva-h" className="display t-s">Nueva sala</h2>
        <div className="mt-4"><RoomForm /></div>
      </section>
    </>
  );
}
