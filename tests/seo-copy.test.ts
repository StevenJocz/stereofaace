import { describe, expect, it } from "vitest";
import { DEFAULT_SITE_SETTINGS } from "@/modules/settings/site";
import { SEO, homeSeo } from "@/lib/seo-copy";

describe("textos SEO por búsquedas", () => {
  it("cada título cabe en una página de resultados (≤ 65) y cada descripción en ≤ 160", () => {
    for (const [k, v] of Object.entries(SEO)) {
      expect(v.title.length, `título de ${k}`).toBeLessThanOrEqual(65);
      expect(v.description.length, `descripción de ${k}`).toBeLessThanOrEqual(160);
      expect(v.description.length, `descripción de ${k}`).toBeGreaterThanOrEqual(90);
    }
  });

  it("cada página lleva las búsquedas de su tema", () => {
    expect(`${SEO.home.title} ${SEO.home.description}`.toLowerCase()).toMatch(/radio en vivo/);
    expect(`${SEO.salas.title} ${SEO.salas.description}`.toLowerCase()).toMatch(/chat/);
    expect(`${SEO.salas.title} ${SEO.salas.description}`.toLowerCase()).toMatch(/amigos|conocer gente/);
    expect(`${SEO.spaces.title} ${SEO.spaces.description}`.toLowerCase()).toMatch(/perfil/);
    expect(`${SEO.radio.title} ${SEO.radio.description}`.toLowerCase()).toMatch(/radio online|radio en vivo/);
  });

  it("no promete lo que el sitio no hace (nada de citas ni de «gratis para siempre» ni de cifras)", () => {
    for (const v of Object.values(SEO)) expect(`${v.title} ${v.description}`).not.toMatch(/citas|pareja|ligar|\d{2,}\s*(mil|usuarios)|#1|mejor del mundo/i);
  });

  it("la portada usa el texto de búsquedas solo si el equipo no personalizó el suyo", () => {
    expect(homeSeo(DEFAULT_SITE_SETTINGS.site)).toEqual(SEO.home);
    const propio = { name: "Mi Radio", tagline: "otra cosa", description: "Texto propio del equipo." };
    expect(homeSeo(propio)).toEqual({ title: "Mi Radio — otra cosa", description: "Texto propio del equipo." });
  });
});
