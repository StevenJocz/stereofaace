import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import type { CameraState } from "@/modules/chat/cameras";
import { FloatingCameras, turnOffWithReason, ViewersMenu, intoView } from "@/ui/rooms/Cameras";
import { PeopleList } from "@/ui/rooms/PeopleList";

const state: CameraState = { on: true, monitors: [], incoming: [], outgoing: [], watching: [], sharing: [] };
const cameras = { state, error: null, act: async () => true, fail: () => undefined };
const base = { avatarUrl: null, verified: false, role: null, status: "online" as const };

describe("cámaras en la sala", () => {
  it("con la cámara encendida me veo en mi propia ventana, en espejo, y puedo apagarla desde ahí", () => {
    const html = renderToStaticMarkup(createElement(FloatingCameras, { cameras, room: "general", selfTrack: null }));
    expect(html).toContain('aria-label="Tu cámara"');
    expect(html).toContain("salas-cam-self");
    expect(html).toContain('aria-label="Apagar tu cámara"');
  });

  it("apagada no hay ventana propia", () => {
    expect(renderToStaticMarkup(createElement(FloatingCameras, { cameras: { ...cameras, state: { ...state, on: false } }, room: "general", selfTrack: null }))).toBe("");
  });

  it("la lista marca a los invitados y no ofrece pedir mi propia cámara", () => {
    const people = [
      { ...base, nickname: "Yo", username: "yo", camera: true, self: true },
      { ...base, nickname: "Otra", username: "otra", camera: true },
      { ...base, nickname: "Visita", username: null, camera: false, guest: true },
    ];
    const html = renderToStaticMarkup(createElement(PeopleList, { people, onPick: () => undefined, onAskCamera: () => undefined }));
    expect(html).toContain("Pedir ver la cámara de Otra");
    expect(html).not.toContain("Pedir ver la cámara de Yo");
    expect(html).toContain("Invitado");
  });
});

describe("cuando el video no abre", () => {
  it("apaga la cámara y deja el motivo a la vista, sin que apagarla lo borre", async () => {
    let error: string | null = null;
    // Como en la sala: cualquier acción limpia el aviso anterior antes de empezar.
    const act = async () => {
      error = null;
      return true;
    };
    await turnOffWithReason(act, (m) => (error = m), "El video no está disponible.");
    expect(error).toBe("El video no está disponible.");
  });
});

describe("quién me está viendo", () => {
  const person = (id: string, nickname: string) => ({ id, nickname, username: null, at: "2026-12-12T00:00:00.000Z" });
  const sharing = [person("a", "Ana"), person("v", "Visita (invitado)"), person("m", "Moderadora")];
  const watched = { ...state, sharing, monitors: [sharing[2]] };

  it("mi ventana tiene un ojo que dice cuántas personas me ven", () => {
    const html = renderToStaticMarkup(createElement(FloatingCameras, { cameras: { ...cameras, state: watched }, room: "general", selfTrack: null }));
    expect(html).toContain('aria-label="Quién te está viendo: 3"');
    expect(html).toContain('aria-expanded="false"');
  });

  it("la lista permite quitar a cada persona, menos a la moderación", () => {
    const html = renderToStaticMarkup(createElement(ViewersMenu, { sharing, monitors: [sharing[2]], onRemove: () => undefined }));
    expect(html).toContain('aria-label="Quitar a Ana"');
    expect(html).toContain('aria-label="Quitar a Visita (invitado)"');
    expect(html).not.toContain('aria-label="Quitar a Moderadora"');
    expect(html).toContain("Moderación");
  });

  it("sin nadie mirando lo dice", () => {
    expect(renderToStaticMarkup(createElement(ViewersMenu, { sharing: [], monitors: [], onRemove: () => undefined }))).toContain("Nadie te está viendo");
  });
});

describe("la lista no se sale de la pantalla", () => {
  it("se corre hacia dentro lo que asome por un lado", () => {
    expect(intoView(250, 434, 375)).toBe(-67);
    expect(intoView(-20, 164, 375)).toBe(28);
    expect(intoView(41, 225, 375)).toBe(0);
  });
});
