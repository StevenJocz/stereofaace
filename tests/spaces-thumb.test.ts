import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { thumbnail } from "@/modules/spaces/thumb";

describe("miniatura de las fotos de perfil", () => {
  it("entrega un WebP pequeño y cuadrado en lugar del original", async () => {
    const original = await sharp({ create: { width: 1200, height: 900, channels: 3, background: "#c00" } }).png().toBuffer();
    const small = await thumbnail("a", original);
    const meta = await sharp(small!).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["webp", 192, 192]);
    expect(small!.byteLength).toBeLessThan(original.byteLength);
  });

  it("si la imagen no se puede leer, lo dice en vez de fallar", async () => {
    expect(await thumbnail("b", new Uint8Array([1, 2, 3]))).toBeNull();
  });
});
