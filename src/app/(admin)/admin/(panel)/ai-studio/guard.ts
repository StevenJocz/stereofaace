import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/session";
import type { Permission } from "@/lib/rbac";
import { isAiStudioEnabled } from "@/modules/aistudio/config";

/** Páginas de AI Studio: 404 si el módulo está apagado; y el permiso se comprueba en el servidor (no solo el menú). */
export async function requireAiStudio(permission: Permission = "aistudio:read") {
  if (!isAiStudioEnabled()) notFound();
  return requirePermission(permission);
}
