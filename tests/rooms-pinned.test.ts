import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import type { DbHandle } from "@/lib/db";
import { users } from "@/db/schema";
import { createRoom, getRoom, updateRoom } from "@/modules/chat/rooms";
import { Ticker } from "@/ui/rooms/Ticker";
import { makeDb } from "./helpers";

let h: DbHandle;
let admin: { id: string; role: "admin" };
const base = { title: "Fijos", slug: "fijos", frequency: "90.1" };

beforeAll(async () => {
  h = await makeDb();
  const [a] = await h.db.insert(users).values({ email: "a@example.com", name: "Admin", role: "admin" }).returning();
  admin = { id: a.id, role: "admin" };
});
afterAll(() => h.close());

describe("mensajes fijos de una sala", () => {
  it("la administración los escribe uno por línea y quedan guardados sin líneas vacías", async () => {
    const room = await createRoom(h.db, admin, { ...base, pinned: "  Bienvenidos \r\n\r\nViernes de techno a las 9\n" });
    expect(room.pinned).toEqual(["Bienvenidos", "Viernes de techno a las 9"]);
    await updateRoom(h.db, admin, room.id, { ...base, pinned: "Solo este" });
    expect((await getRoom(h.db, "fijos", { signedIn: false })).pinned).toEqual(["Solo este"]);
    await updateRoom(h.db, admin, room.id, { ...base, pinned: "" });
    expect((await getRoom(h.db, "fijos", { signedIn: false })).pinned).toEqual([]);
  });

  it("como mucho 5, de 200 letras cada uno", async () => {
    await expect(createRoom(h.db, admin, { ...base, slug: "seis", pinned: "1\n2\n3\n4\n5\n6" })).rejects.toThrow(/5 mensajes fijos/);
    await expect(createRoom(h.db, admin, { ...base, slug: "largo", pinned: "x".repeat(201) })).rejects.toThrow(/200 letras/);
  });

  it("salen fijados en la cinta de la sala, además de las reglas", () => {
    const html = renderToStaticMarkup(createElement(Ticker, { rules: "Respeto primero", pinned: ["Viernes de techno", "Pide tu canción"], announcements: [] }));
    for (const text of ["Respeto primero", "Viernes de techno", "Pide tu canción"]) expect(html).toContain(text);
    // Como la cinta de la portada: separados con flechas, sin etiqueta.
    expect(html).not.toContain("Fijado");
    expect(html.slice(0, html.indexOf("</ul>")).match(/<li><span/g)).toHaveLength(3);
  });
});

describe("enlaces en los mensajes fijos", () => {
  const render = (text: string) => renderToStaticMarkup(createElement(Ticker, { rules: null, pinned: [text], announcements: [] }));

  it("una dirección se puede tocar y abre en otra pestaña, sin sacar a nadie de la sala", () => {
    const html = render("Lee https://stereoface.online/politicas.");
    expect(html).toContain('href="https://stereoface.online/politicas"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
    expect(html).toContain("</a>.");
  });

  it("se puede poner un texto en vez de la dirección, y también rutas del propio sitio", () => {
    const html = render("[Políticas de la comunidad](/politicas) y [Instagram](https://instagram.com/stereoface)");
    expect(html).toContain('href="/politicas"');
    expect(html).toMatch(/>Políticas de la comunidad<\/a>/);
    expect(html).toContain('href="https://instagram.com/stereoface"');
  });

  it("nada que ejecute código ni lleve a otro sitio disfrazado de ruta", () => {
    for (const bad of ["[x](javascript:alert(1))", "[x](//malo.example)", "[x](data:text/html,hola)", "[x](/\\malo.example)"]) expect(render(bad)).not.toContain("<a ");
  });

  it("las repeticiones de la cinta no se recorren con el teclado", () => {
    const links = render("[Políticas](/politicas)").match(/<a [^>]*>/g)!;
    expect(links.filter((a) => !a.includes('tabindex="-1"'))).toHaveLength(1);
  });

  it("un mensaje corto se repite hasta llenar la pantalla, para que la cinta no parezca reiniciarse", () => {
    const html = render("Hola");
    const firstCopy = html.slice(0, html.indexOf("</ul>"));
    // Unos 100 px por repetición: 20 cubren cualquier pantalla.
    expect(firstCopy.match(/Hola/g)!.length).toBeGreaterThanOrEqual(20);
    // El lector de pantalla lo oye una sola vez.
    expect(firstCopy.match(/<li>/g)).toHaveLength(1);
  });
});
