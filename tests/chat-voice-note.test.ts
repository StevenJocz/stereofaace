import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { AttachmentView } from "@/ui/chat/Attachments";
import { clock, peaks } from "@/ui/chat/VoiceNote";
import { contour, perimeter, swell } from "@/ui/chat/VoiceWaves";

describe("nota de voz como en WhatsApp", () => {
  it("tiene su botón de reproducir, onda y tiempo, sin los controles grises del navegador", () => {
    const html = renderToStaticMarkup(createElement(AttachmentView, { attachment: "voice:00000000-0000-4000-8000-000000000009" }));
    expect(html).toContain('aria-label="Reproducir nota de voz"');
    expect(html).toContain('class="vn-wave"');
    expect(html).toContain('aria-label="Avance de la nota de voz"');
    expect(html).toContain("0:00");
    expect(html).not.toMatch(/<audio[^>]*controls/);
    // Las ondas del contorno son adorno y solo existen mientras suena.
    expect(html).not.toContain("<canvas");
  });

  it("la onda sale del audio real: la parte fuerte es alta y el silencio bajo", () => {
    const samples = Float32Array.from([...Array(100).fill(0), ...Array(100).fill(0.5), ...Array(100).fill(-0.25)]);
    const [silencio, fuerte, medio] = peaks(samples, 3);
    expect(fuerte).toBe(1);
    expect(medio).toBeCloseTo(0.5);
    expect(silencio).toBeLessThan(0.2);
  });

  it("el tiempo se muestra en minutos y segundos", () => {
    expect([clock(0), clock(7.6), clock(65), clock(Infinity), clock(NaN)]).toEqual(["0:00", "0:07", "1:05", "0:00", "0:00"]);
  });
});

describe("ondas alrededor de la burbuja", () => {
  const [w, h, r] = [200, 80, 14];
  it("recorren todo el contorno redondeado, siempre hacia fuera", () => {
    const total = perimeter(w, h, r);
    expect(total).toBeCloseTo(2 * (w - 2 * r) + 2 * (h - 2 * r) + 2 * Math.PI * r);
    for (let d = 0; d < total; d += 3) {
      const p = contour(w, h, r, d);
      // El punto está en el borde y un paso hacia fuera sale de la burbuja.
      expect(p.x).toBeGreaterThanOrEqual(-0.001);
      expect(p.x).toBeLessThanOrEqual(w + 0.001);
      expect(p.y).toBeGreaterThanOrEqual(-0.001);
      expect(p.y).toBeLessThanOrEqual(h + 0.001);
      expect(Math.hypot(p.nx, p.ny)).toBeCloseTo(1);
      expect(Math.hypot(p.x + p.nx - w / 2, p.y + p.ny - h / 2)).toBeGreaterThan(Math.hypot(p.x - w / 2, p.y - h / 2));
    }
  });
});

describe("forma de la onda", () => {
  it("tiene picos y valles desiguales, siempre entre 0 y 1, y la vuelta cierra sin salto", () => {
    const values = Array.from({ length: 200 }, (_, i) => swell(i / 200, 1.3));
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...values)).toBeLessThanOrEqual(1);
    expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(0.6);
    expect(swell(0, 1.3)).toBeCloseTo(swell(1, 1.3));
    expect(swell(0.2, 0)).not.toBeCloseTo(swell(0.2, 1));
  });
});
