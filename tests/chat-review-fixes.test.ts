import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbHandle } from "@/lib/db";
import type { Actor } from "@/lib/rbac";
import { chatMembers, roomMembers, users } from "@/db/schema";
import type { SessionUser } from "@/modules/users/auth";
import { userGifsHandler } from "@/modules/chat/http";
import { muteClient, postMessage, saveChatConfig } from "@/modules/chat/service";
import { chatStream } from "@/modules/chat/stream";
import { makeDb } from "./helpers";

let h: DbHandle;
let n = 0;
const mk = async (role: Actor["role"], chatRole?: "moderator"): Promise<SessionUser> => {
  const name = `r${++n}`;
  const [u] = await h.db.insert(users).values({ email: `${name}@example.com`, name: `Persona ${n}`, role }).returning();
  if (chatRole) await h.db.insert(roomMembers).values({ conversationId: "00000000-0000-4000-8000-000000000001", userId: u.id, role: chatRole });
  return { id: u.id, role: u.role, email: u.email, name: u.name };
};
const client = (u: Actor) => "u" + u.id.replace(/-/g, "");
let admin: SessionUser;
beforeAll(async () => {
  h = await makeDb();
  admin = await mk("admin");
  await saveChatConfig(h.db, admin, { enabled: true, requestsEnabled: true });
});
afterAll(() => h.close());

describe("sanciones", () => {
  it("un moderador silenciado no puede levantarse el silencio", async () => {
    const mod = await mk("oyente", "moderator");
    await muteClient(h.db, admin, client(mod), 30);
    await expect(muteClient(h.db, mod, client(mod), 0)).rejects.toMatchObject({ code: "chat_protected" });
    await expect(postMessage(h.db, { clientId: client(mod), userId: mod.id, nickname: "Mod", text: "hola" })).rejects.toMatchObject({ code: "chat_muted" });
  });

  it("un expulsado no puede subir GIF a la comunidad", async () => {
    const fuera = await mk("oyente");
    await h.db.insert(chatMembers).values({ userId: fuera.id, bannedAt: new Date() });
    const request = new Request("http://localhost:3000/api/chat/gifs", { method: "POST", headers: { origin: "http://localhost:3000", "content-length": "10" } });
    const res = await userGifsHandler(h.db, fuera, request, "no-se-usa");
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("chat_banned");
  });
});

describe("encender el chat con el panel abierto", () => {
  it("entrega el historial sin tener que cerrar y abrir", async () => {
    await postMessage(h.db, { clientId: "c1", nickname: "Ana", text: "de antes" });
    await saveChatConfig(h.db, admin, { enabled: false, requestsEnabled: true });
    const abort = new AbortController();
    const res = await chatStream(h.db, { after: undefined, user: null, ip: "2.2.2.2", signal: abort.signal });
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let text = "";
    const until = async (found: () => boolean) => {
      while (!found()) {
        const chunk = await Promise.race([reader.read(), new Promise<never>((_, no) => setTimeout(() => no(new Error("sin historial")), 3000))]);
        text += decoder.decode(chunk.value);
      }
    };
    await until(() => text.includes("event: hello"));
    expect(text).not.toContain("de antes");
    await saveChatConfig(h.db, admin, { enabled: true, requestsEnabled: true });
    await until(() => text.includes("de antes"));
    abort.abort();
  });
});
