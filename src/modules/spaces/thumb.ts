import sharp from "sharp";

/** Las fotos se suben de hasta 5 MB y se ven en círculos pequeños: se entregan reducidas. */
const SIDE = 192;
const KEEP = 300;
/** Por clave de imagen: una foto nueva tiene clave nueva. Quién puede verla se comprueba antes, en cada petición. */
const cache = new Map<string, Uint8Array>();

export async function thumbnail(key: string, bytes: Uint8Array): Promise<Uint8Array | null> {
  const known = cache.get(key);
  if (known) return known;
  try {
    const small = new Uint8Array(await sharp(bytes).rotate().resize(SIDE, SIDE, { fit: "cover" }).webp({ quality: 78 }).toBuffer());
    if (cache.size >= KEEP) cache.delete(cache.keys().next().value!);
    cache.set(key, small);
    return small;
  } catch {
    return null;
  }
}
