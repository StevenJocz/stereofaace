import { eq } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { chatStyles } from "./schema";

export type ChatStyle = { text: string; bubble: string };
/** Un texto debe leerse sobre su fondo (WCAG AA). */
export const MIN_CONTRAST = 4.5;

/** Solo #rgb o #rrggbb. Cualquier otra cosa (nombres, rgb(), url(), CSS) se rechaza: el color llega luego a un estilo en línea de todos. */
export function normalizeColor(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v);
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  return `#${h.toLowerCase()}`;
}

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Colores normalizados, o null si alguno no es válido o el texto no se lee sobre el fondo. */
export function validateStyle(text: unknown, bubble: unknown): ChatStyle | null {
  const t = normalizeColor(text);
  const b = normalizeColor(bubble);
  return t && b && contrastRatio(t, b) >= MIN_CONTRAST ? { text: t, bubble: b } : null;
}

export async function getStyle(db: Db, userId: string): Promise<ChatStyle | null> {
  const [r] = await db.select().from(chatStyles).where(eq(chatStyles.userId, userId));
  return r ? validateStyle(r.textColor, r.bubbleColor) : null;
}

export async function saveStyle(db: Db, userId: string, style: ChatStyle | null): Promise<void> {
  if (!style) {
    await db.delete(chatStyles).where(eq(chatStyles.userId, userId));
    return;
  }
  const now = new Date();
  await db.insert(chatStyles).values({ userId, textColor: style.text, bubbleColor: style.bubble, updatedAt: now }).onConflictDoUpdate({ target: chatStyles.userId, set: { textColor: style.text, bubbleColor: style.bubble, updatedAt: now } });
}

/** Estilo guardado en el mensaje (JSON «texto|fondo»), revalidado al leerlo. */
export const encodeStyle = (s: ChatStyle | null): string | null => (s ? `${s.text}|${s.bubble}` : null);
export function decodeStyle(v: string | null): ChatStyle | null {
  const [t, b] = (v ?? "").split("|");
  return validateStyle(t, b);
}
