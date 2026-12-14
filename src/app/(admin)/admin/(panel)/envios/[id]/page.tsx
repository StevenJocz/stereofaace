import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { can } from "@/lib/rbac";
import { getSubmission, reviewOptions } from "@/modules/submissions/review";
import { PageHead } from "@/ui/admin/fields";
import { SubmissionForms } from "@/ui/admin/SubmissionForms";

const STATUS = { pending: "Pendiente", processing: "En proceso", accepted: "Aceptado", rejected: "Rechazado" } as const;

export default async function SubmissionPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ hecho?: string; correo?: string }>;
}) {
  const user = await requirePermission("submission:read");
  const { id } = await params;
  const { hecho, correo } = await searchParams;
  const db = await getDb();
  const s = await getSubmission(db, user, id);
  if (!s) notFound();
  const open = s.status === "pending" || s.status === "processing";
  const options = open && can(user.role, "submission:review") ? await reviewOptions(db, user, s.artistName) : null;
  return (
    <>
      <PageHead
        eyebrow={`Envío · ${STATUS[s.status]}`}
        title={`${s.artistName} · ${s.songTitle}`}
        action={
          <Link href="/admin/envios" className="btn">
            Volver
          </Link>
        }
      />
      {hecho && (
        <p role="status" className="panel mono mt-6 p-4 text-accent-ink">
          Envío {hecho === "aceptado" ? "aceptado" : "rechazado"}.{" "}
          {correo === "1" ? "Se avisó por correo." : `No se envió correo: escríbele a ${s.email}.`}
        </p>
      )}
      {open && (
        <div className="mt-8 flex flex-wrap items-start gap-6">
          {/* eslint-disable-next-line @next/next/no-img-element -- archivo privado servido con sesión */}
          <img src={`/api/submissions/${s.id}/photo`} alt={s.artistName} className="w-[220px] rounded-[10px] border border-line" />
          <audio controls preload="none" src={`/api/submissions/${s.id}/song`} className="w-full max-w-[420px]" />
        </div>
      )}
      <dl className="mt-8 grid max-w-[75ch] gap-4">
        {[
          ["Correo", s.email],
          ["Integrantes", s.members],
          ["Sobre la canción", s.songDescription],
          ["Biografía", s.bio],
          ["Motivo del rechazo", s.rejectReason],
        ].map(([label, value]) =>
          value ? (
            <div key={label}>
              <dt className="mono text-muted">{label}</dt>
              <dd className="whitespace-pre-line">{value}</dd>
            </div>
          ) : null,
        )}
        {Object.entries(s.links).length > 0 && (
          <div>
            <dt className="mono text-muted">Enlaces</dt>
            {Object.entries(s.links).map(([name, url]) => (
              <dd key={name}>
                <a href={url} target="_blank" rel="noopener noreferrer" className="break-all text-accent-ink underline">
                  {url}
                </a>
              </dd>
            ))}
          </div>
        )}
      </dl>
      {options && <SubmissionForms id={s.id} {...options} />}
    </>
  );
}
