import { describe, expect, it } from "vitest";
import { applyHello, mergeMessages } from "@/ui/chat/chat-client";
import { EMOJI_GROUPS, withEmoticons } from "@/ui/chat/emojis";

const m = (id: number) => ({ id, kind: "message" as const, role: null, nickname: "A", verified: false, body: `m${id}`, artist: null, note: null, gif: null, attachment: null, guest: false, style: null, at: "2026-11-17T00:00:00Z", mine: false });

describe("mergeMessages", () => {
  it("suma lo nuevo en orden y sin repetir", () => {
    expect(mergeMessages([m(1), m(2)], [m(2), m(3)]).map((x) => x.id)).toEqual([1, 2, 3]);
  });
  it("sin nada nuevo devuelve la misma lista", () => {
    const a = [m(1)];
    expect(mergeMessages(a, [])).toBe(a);
  });
  it("conserva solo los últimos N", () => {
    const many = Array.from({ length: 10 }, (_, i) => m(i + 1));
    expect(mergeMessages([], many, 4).map((x) => x.id)).toEqual([7, 8, 9, 10]);
  });
});

describe("applyHello", () => {
  it("al reconectar suma lo perdido y quita lo borrado", () => {
    expect(applyHello([m(1), m(2)], [m(3)], [2]).map((x) => x.id)).toEqual([1, 3]);
  });
});

describe("emojis", () => {
  it("hay varios grupos con emojis sin repetir dentro de cada grupo", () => {
    expect(EMOJI_GROUPS.length).toBeGreaterThanOrEqual(4);
    for (const g of EMOJI_GROUPS) expect(new Set(g.items).size).toBe(g.items.length);
  });
});

describe("atajos de texto", () => {
  it("convierte las caritas clásicas", () => {
    expect(withEmoticons(":) :( :D ;) :P :O <3")).toBe("🙂 🙁 😃 😉 😛 😮 ❤️");
    expect(withEmoticons(":'( xD :| :* B)")).toBe("😢 😆 😐 😘 😎");
  });
  it("no toca lo que va pegado a otras palabras", () => {
    expect(withEmoticons("C:Downloads (ver:D) a<3b")).toBe("C:Downloads (ver:D) a<3b");
  });
  it("hay al menos seis grupos de emojis", () => {
    expect(EMOJI_GROUPS.length).toBeGreaterThanOrEqual(6);
  });
});
