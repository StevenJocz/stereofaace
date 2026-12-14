"use server";

import { redirect } from "next/navigation";
import { guard, str, strs, type FormState } from "@/lib/admin/form";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { acceptSubmission, rejectSubmission, type ReviewResult } from "@/modules/submissions/review";

async function decide(fd: FormData, outcome: "aceptado" | "rechazado", work: (id: string) => Promise<ReviewResult>): Promise<FormState> {
  const id = str(fd, "id") ?? "";
  let mailed = false;
  const state = await guard(fd, "envios", async () => {
    mailed = (await work(id)).mailed;
  });
  // redirect() lanza una excepción especial: debe ir fuera del try/catch.
  if (state?.ok) redirect(`/admin/envios/${id}?hecho=${outcome}&correo=${mailed ? 1 : 0}`);
  return state;
}

export async function acceptSubmissionAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  return decide(fd, "aceptado", async (id) =>
    acceptSubmission(await getDb(), user, id, { artistId: str(fd, "artistId") ?? "new", programId: str(fd, "programId"), genreIds: strs(fd, "genreIds") }),
  );
}

export async function rejectSubmissionAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  return decide(fd, "rechazado", async (id) => rejectSubmission(await getDb(), user, id, str(fd, "reason") ?? ""));
}
