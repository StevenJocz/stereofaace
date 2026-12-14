import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbHandle } from "@/lib/db";
import { GENERAL_ID } from "@/modules/chat/conversations";
import { lobbyData } from "@/modules/chat/lobby";
import { replayFor } from "@/modules/chat/replay-store";
import type { PublicMessage } from "@/modules/chat/service";
import { siteSettings } from "@/modules/settings/schema";
import { advance, restore, withParticipants, withReplay, type ReplayTurn } from "@/ui/chat/replay";
import { makeDb } from "./helpers";

const turns: ReplayTurn[] = [
  { at: 3, nickname: "Marcela", body: "Hola", role: "boss", guest: false },
  { at: 60, nickname: "Camila", body: "Buenas", role: null, guest: true },
];
const real = (id: number, at: number) => ({ id, at: new Date(at).toISOString(), body: "real" }) as PublicMessage;

describe("conversación que se va reproduciendo para cada visitante", () => {
  it("aparece de a uno según el tiempo que se ha estado en la sala", () => {
    let state = restore(null, "v1");
    state = advance(state, turns, 2, 1000);
    expect(state.times).toEqual([]);
    state = advance(state, turns, 1, 2000);
    expect(state.times).toEqual([2000]);
    state = advance(state, turns, 57, 9000);
    expect(state.times).toEqual([2000, 9000]);
  });

  it("al volver sigue donde iba; si la conversación cambió, empieza de nuevo", () => {
    const saved = JSON.stringify(advance(restore(null, "v1"), turns, 30, 500));
    expect(restore(saved, "v1")).toEqual({ v: "v1", elapsed: 30, times: [500] });
    expect(restore(saved, "v2")).toEqual({ v: "v2", elapsed: 0, times: [] });
    expect(restore("roto{", "v1").elapsed).toBe(0);
  });

  it("se intercala por hora con los mensajes reales sin desordenar los identificadores", () => {
    const list = withReplay([real(7, 1000), real(9, 5000)], turns, [2000, 9000]);
    expect(list.map((m) => m.body)).toEqual(["real", "Hola", "real", "Buenas"]);
    expect(list.map((m) => m.id)).toEqual([...list.map((m) => m.id)].sort((a, b) => a - b));
    expect(list.filter((m) => !Number.isInteger(m.id)).map((m) => m.nickname)).toEqual(["Marcela", "Camila"]);
  });
});

describe("participantes de la conversación en la lista de la sala", () => {
  it("salen todos una vez, con su rango, sin repetir a quien ya está de verdad", () => {
    const here = [{ nickname: "Camila", username: "camila", avatarUrl: null, verified: false, role: null, camera: false, status: "online" as const }];
    const list = withParticipants(here, [...turns, turns[0]]);
    expect(list.map((p) => [p.nickname, p.role, Boolean(p.guest)])).toEqual([["Camila", null, false], ["Marcela", "boss", false]]);
  });
});

describe("conversación guardada en los ajustes", () => {
  let handle: DbHandle;
  beforeAll(async () => {
    handle = await makeDb();
  });
  afterAll(() => handle.close());

  it("solo la tiene la sala para la que se escribió", async () => {
    expect(await replayFor(handle.db, GENERAL_ID)).toBeNull();
    await handle.db.insert(siteSettings).values({ key: "chat.replay", value: { version: "v1", rooms: { [GENERAL_ID]: turns } } });
    expect(await replayFor(handle.db, GENERAL_ID)).toEqual({ version: "v1", turns });
    expect(await replayFor(handle.db, "00000000-0000-4000-8000-000000000002")).toBeNull();
    // El lobby cuenta a sus participantes, una vez cada uno.
    const rooms = (await lobbyData(handle.db, null)).rooms;
    expect(rooms.map((r) => r.online)).toEqual([2, 0, 0]);
  });
});
