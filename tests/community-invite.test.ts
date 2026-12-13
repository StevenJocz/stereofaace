import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { CommunityBanner, CommunityInvite } from "@/ui/community/CommunityInvite";

describe("invitaciones a la comunidad", () => {
  it("la franja de la portada invita a unirse y lleva a las salas y al registro", () => {
    const html = renderToStaticMarkup(createElement(CommunityBanner, { signedIn: false }));
    expect(html).toContain("Únete a la comunidad StereoFace");
    expect(html).toContain('href="/salas"');
    expect(html).toContain('href="/spaces/registro"');
  });

  it("a quien ya tiene sesión no le pide registrarse de nuevo", () => {
    const html = renderToStaticMarkup(createElement(CommunityBanner, { signedIn: true }));
    expect(html).toContain('href="/salas"');
    expect(html).not.toContain('href="/spaces/registro"');
  });

  it("la invitación junto a Spaces lleva a las salas sin inventar cifras", () => {
    const html = renderToStaticMarkup(createElement(CommunityInvite));
    expect(html).toContain('href="/salas"');
    expect(html).not.toMatch(/\d+\s+(personas|en línea|conectad)/i);
  });

  it("la franja lleva un chat ilustrado animado, decorativo y sin usuarios inventados", () => {
    const html = renderToStaticMarkup(createElement(CommunityBanner, { signedIn: false }));
    const art = html.slice(html.indexOf('class="cm-chat"'));
    expect(html).toContain('class="cm-chat" aria-hidden="true"');
    expect(art).toContain("cm-typing");
    expect(art.match(/class="cm-msg/g)?.length).toBeGreaterThanOrEqual(3);
    expect(art).not.toContain("@");
    expect(art).not.toContain("COMUNIDAD");
    expect(renderToStaticMarkup(createElement(CommunityBanner, { signedIn: false }))).toContain('<p class="cm-ghost" aria-hidden="true">COMUNIDAD</p>');
    // La conversación sube en bucle: la lista va dos veces para que no se note el salto.
    expect(art).toContain('class="cm-track"');
    expect(art.match(/¿Qué suena ahora\?/g)?.length).toBe(2);
  });
});
