import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { FloatingNotes } from "@/ui/community/FloatingNotes";

describe("notas flotantes del chat", () => {
  it("son decorativas y suficientes para llenar el espacio de la sala", () => {
    const html = renderToStaticMarkup(createElement(FloatingNotes));
    expect(html).toContain('class="fn-layer" aria-hidden="true"');
    expect(html.match(/class="fn-lane"/g)?.length).toBeGreaterThanOrEqual(10);
  });
});
