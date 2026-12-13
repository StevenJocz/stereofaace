"use client";

import { useActionState } from "react";
import { saveRoomAction, teamAction } from "@/app/(admin)/admin/(panel)/salas/actions";
import type { FormState } from "@/lib/admin/form";
import type { Room } from "@/modules/chat/rooms";
import { Message } from "./fields";

const Field = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <label className="block">
    <span className="mono muted block">{label}</span>
    {children}
  </label>
);

/** Crear (sin `room`) o editar una sala. */
export function RoomForm({ room }: { room?: Room }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveRoomAction, null);
  // Tras un error se conserva lo escrito.
  const value = (name: string, fallback: string) => (state && !state.ok ? String(state.values?.[name] ?? "") : fallback);
  return (
    <form key={state?.nonce ?? "sala"} action={action} className="grid gap-3 sm:grid-cols-3" noValidate>
      {room && <input type="hidden" name="id" value={room.id} />}
      <Field label="Nombre">
        <input name="title" className="input w-full" maxLength={40} defaultValue={value("title", room?.title ?? "")} required />
      </Field>
      <Field label="Dirección (/salas/…)">
        <input name="slug" className="input w-full" maxLength={30} placeholder="techno" defaultValue={value("slug", room?.slug ?? "")} readOnly={room?.slug === "general"} required />
      </Field>
      <Field label="Frecuencia">
        <input name="frequency" className="input w-full" maxLength={5} placeholder="107.7" defaultValue={value("frequency", room?.frequency ?? "")} required />
      </Field>
      <div className="sm:col-span-3">
        <Field label="Descripción">
          <input name="description" className="input w-full" maxLength={200} defaultValue={value("description", room?.description ?? "")} />
        </Field>
      </div>
      <div className="sm:col-span-3">
        <Field label="Reglas (se muestran fijadas en la sala)">
          <textarea name="rules" className="input w-full" rows={2} maxLength={500} defaultValue={value("rules", room?.rules ?? "")} />
        </Field>
      </div>
      <div className="sm:col-span-3">
        <Field label="Mensajes fijos (uno por línea, máximo 5; quedan en la cinta de arriba de la sala). Enlaces: pega la dirección o escribe [texto](dirección)">
          <textarea name="pinned" className="input w-full" rows={4} maxLength={1100} placeholder={"Viernes de techno a las 9 p. m.\n[Políticas de privacidad](/pagina/privacidad)"} defaultValue={value("pinned", room?.pinned.join("\n") ?? "")} />
        </Field>
      </div>
      <label className="flex items-center gap-2 sm:col-span-3">
        <input type="checkbox" name="publicRead" defaultChecked={room?.publicRead ?? true} />
        Visible para visitantes sin cuenta
      </label>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-3">
        <button type="submit" className="btn" disabled={pending}>{room ? "Guardar cambios" : "Crear sala"}</button>
        <Message state={state} />
      </div>
    </form>
  );
}

export function AppointForm({ roomId }: { roomId: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(teamAction, null);
  return (
    <form key={state?.nonce ?? "equipo"} action={action} className="flex flex-wrap items-end gap-3" noValidate>
      <input type="hidden" name="id" value={roomId} />
      <Field label="@usuario">
        <input name="username" className="input" maxLength={21} placeholder="@usuario" required />
      </Field>
      <Field label="Rango">
        <select name="role" className="input" defaultValue="moderator">
          <option value="boss">Jefe (máximo 3)</option>
          <option value="moderator">Moderador</option>
          <option value="speaker">Altavoz</option>
        </select>
      </Field>
      <button type="submit" className="btn" disabled={pending}>Nombrar</button>
      <Message state={state} />
    </form>
  );
}
