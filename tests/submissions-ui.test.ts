import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Promo } from "@/ui/submissions/Promo";
import { Sent } from "@/ui/submissions/Sent";
import { SubmitForm } from "@/ui/submissions/SubmitForm";

describe("envío de música", () => {
  it("la confirmación nombra a la banda y su canción y ofrece escuchar la radio o enviar otra", () => {
    const html = renderToStaticMarkup(createElement(Sent, { artist: "Los Nuevos", song: "Primera", photo: null, onAgain: () => undefined }));
    for (const text of ["¡Ya está en la cabina!", "Los Nuevos", "Primera", 'href="/radio"', "Enviar otra canción"]) expect(html).toContain(text);
  });

  it("la franja de la portada invita a enviar música", () => {
    const html = renderToStaticMarkup(createElement(Promo));
    for (const text of ["Que tu ruido", "suene aquí", 'href="/enviar-musica"', "vn-waves"]) expect(html).toContain(text);
  });

  it("el formulario conserva todos los campos que espera el servidor", () => {
    const html = renderToStaticMarkup(createElement(SubmitForm));
    const names = ["email", "artistName", "members", "songTitle", "songDescription", "bio", "song", "photo", "rights", "website", "link_instagram", "link_web"];
    for (const name of names) expect(html).toContain(`name="${name}"`);
  });
});
