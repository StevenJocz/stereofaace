import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Halo } from "@/ui/chat/Halo";

const render = (active: boolean) => renderToStaticMarkup(createElement(Halo, { pad: 10, active } as Parameters<typeof Halo>[0], createElement("b", null, "disco")));

describe("burbuja viva alrededor de un disco", () => {
  it("solo dibuja las ondas cuando está activa, sin quitar lo que envuelve", () => {
    expect(render(true)).toContain("vn-waves");
    expect(render(false)).not.toContain("vn-waves");
    expect(render(false)).toContain("disco");
  });
});
