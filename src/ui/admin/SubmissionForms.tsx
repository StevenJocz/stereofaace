"use client";

import { useActionState } from "react";
import { acceptSubmissionAction, rejectSubmissionAction } from "@/app/(admin)/admin/(panel)/envios/actions";
import type { FormState } from "@/lib/admin/form";
import { Field, Message } from "./fields";

type Option = { id: string; name: string };

export function SubmissionForms({ id, programs, genres, matches }: { id: string; programs: Option[]; genres: Option[]; matches: Option[] }) {
  const [accepted, accept, accepting] = useActionState<FormState, FormData>(acceptSubmissionAction, null);
  const [rejected, reject, rejecting] = useActionState<FormState, FormData>(rejectSubmissionAction, null);
  const busy = accepting || rejecting;

  return (
    <div className="mt-8 grid gap-6 lg:grid-cols-2">
      <form action={accept} className="panel grid content-start gap-4 p-5">
        <h2 className="display t-s">Aceptar</h2>
        <input type="hidden" name="id" value={id} />
        <p className="text-muted">La canción entra en la lista «Emergentes».</p>
        <Field label="Ficha de artista" name="artistId">
          <select id="artistId" name="artistId" className="input" defaultValue={matches[0]?.id ?? "new"}>
            {matches.map((a) => (
              <option key={a.id} value={a.id}>
                Usar la ficha existente «{a.name}»
              </option>
            ))}
            <option value="new">Crear una ficha nueva</option>
          </select>
        </Field>
        <Field label="Programa (opcional)" name="programId" hint={programs.length === 0 ? "No hay programas con lista de música disponibles." : "Además de Emergentes."}>
          <select id="programId" name="programId" className="input" defaultValue="">
            <option value="">Ninguno</option>
            {programs.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        <fieldset>
          <legend className="mono mb-2 text-muted">Géneros de la ficha nueva (opcional)</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {genres.map((g) => (
              <label key={g.id} className="flex items-center gap-2">
                <input type="checkbox" name="genreIds" value={g.id} />
                {g.name}
              </label>
            ))}
          </div>
        </fieldset>
        <button type="submit" className="btn btn-accent justify-self-start" disabled={busy}>
          {accepting ? "Subiendo a la radio…" : "Aceptar y publicar"}
        </button>
        <Message state={accepted} />
      </form>

      <form action={reject} className="panel grid content-start gap-4 p-5">
        <h2 className="display t-s">Rechazar</h2>
        <input type="hidden" name="id" value={id} />
        <p className="text-muted">Se borran la canción y la foto. No se puede deshacer.</p>
        <Field label="Motivo (opcional, se le envía al artista)" name="reason">
          <textarea id="reason" name="reason" className="input" maxLength={500} />
        </Field>
        <button type="submit" className="btn justify-self-start" disabled={busy}>
          {rejecting ? "Rechazando…" : "Rechazar"}
        </button>
        <Message state={rejected} />
      </form>
    </div>
  );
}
