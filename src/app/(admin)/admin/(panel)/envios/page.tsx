import Link from "next/link";
import { requirePermission } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { formatShortDate } from "@/lib/time";
import { listSubmissions } from "@/modules/submissions/review";
import { PageHead } from "@/ui/admin/fields";

const TABS = [
  ["pending", "Pendientes"],
  ["accepted", "Aceptados"],
  ["rejected", "Rechazados"],
] as const;

export default async function SubmissionsPage({ searchParams }: { searchParams: Promise<{ estado?: string }> }) {
  const user = await requirePermission("submission:read");
  const { estado } = await searchParams;
  const status = TABS.find(([k]) => k === estado)?.[0] ?? "pending";
  const items = await listSubmissions(await getDb(), user, status);
  return (
    <>
      <PageHead eyebrow="Audiencia" title="Envíos de música" />
      <nav aria-label="Estado" className="mono mt-6 flex flex-wrap gap-2">
        {TABS.map(([key, label]) => (
          <Link key={key} href={`/admin/envios?estado=${key}`} aria-current={key === status ? "page" : undefined} className={key === status ? "btn btn-accent" : "btn"}>
            {label}
          </Link>
        ))}
      </nav>
      {items.length === 0 ? (
        <p className="mt-8 text-muted">No hay envíos aquí.</p>
      ) : (
        <ul className="mt-6 grid gap-2">
          {items.map((s) => (
            <li key={s.id} className="panel p-4">
              <Link href={`/admin/envios/${s.id}`} className="font-bold hover:text-accent-ink">
                {s.artistName} · {s.songTitle}
              </Link>
              <span className="mono muted block text-[0.72rem]">
                Enviado {formatShortDate(s.createdAt)}
                {s.status === "processing" ? " · en proceso" : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
