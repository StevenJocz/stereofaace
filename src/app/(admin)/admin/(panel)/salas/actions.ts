"use server";

import { guard, str, type FormState } from "@/lib/admin/form";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { setRoomRole, userIdByUsername } from "@/modules/chat/moderation";
import { closeMessageReport } from "@/modules/chat/reports";
import { createRoom, moveRoom, setRoomArchived, updateRoom } from "@/modules/chat/rooms";
import { isRoomRole } from "@/modules/chat/roles";
import { deleteMessage } from "@/modules/chat/service";

const need = (v: string | undefined, what: string) => {
  if (!v) throw new DomainError("bad_request", `Falta ${what}`);
  return v;
};

const roomFields = (fd: FormData) => ({
  title: str(fd, "title") ?? "",
  slug: str(fd, "slug") ?? "",
  frequency: str(fd, "frequency") ?? "",
  description: str(fd, "description") ?? "",
  rules: str(fd, "rules") ?? "",
  pinned: str(fd, "pinned") ?? "",
  publicRead: fd.get("publicRead") === "on",
});

export async function saveRoomAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  return guard(fd, "salas", async () => {
    const db = await getDb();
    const id = str(fd, "id");
    if (id) await updateRoom(db, user, id, roomFields(fd));
    else await createRoom(db, user, roomFields(fd));
    return id ? "Guardada" : "Sala creada";
  });
}

export async function archiveRoomAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  return guard(fd, "salas", async () => {
    await setRoomArchived(await getDb(), user, need(str(fd, "id"), "la sala"), str(fd, "value") === "1");
    return "Listo";
  });
}

export async function moveRoomAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  return guard(fd, "salas", async () => {
    await moveRoom(await getDb(), user, need(str(fd, "id"), "la sala"), str(fd, "value") === "-1" ? -1 : 1);
    return "Listo";
  });
}

/** Nombra por @usuario, o por id al quitar a alguien de la lista. */
export async function teamAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  return guard(fd, "salas", async () => {
    const db = await getDb();
    const role = str(fd, "role");
    const userId = str(fd, "userId") ?? (await userIdByUsername(db, need(str(fd, "username"), "el @usuario")));
    await setRoomRole(db, user, need(str(fd, "id"), "la sala"), userId, isRoomRole(role) ? role : null);
    return "Listo";
  });
}

export async function reportAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  return guard(fd, "salas", async () => {
    const db = await getDb();
    const message = Number(str(fd, "message"));
    if (message > 0) await deleteMessage(db, user, message);
    await closeMessageReport(db, user, need(str(fd, "id"), "el reporte"));
    return "Listo";
  });
}
