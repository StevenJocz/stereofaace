import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { DbHandle } from "@/lib/db";
import { seedBase } from "@/db/seed-base";
import { spaceProfiles } from "@/db/schema";
import { registerListener } from "@/modules/spaces/accounts";
import { publishSpace } from "@/modules/spaces/profile";
import { listSpaceSlugs } from "@/modules/spaces/public";
import { makeDb } from "./helpers";

let h: DbHandle;
const MAIL = { mailer: { configured: false, send: async () => undefined }, siteUrl: "http://localhost:3000" };
let n = 0;
async function person(published = true) {
  const username = `seo${++n}`;
  const r = await registerListener(h.db, { email: `${username}@example.com`, password: "una-clave-larga-123", username }, MAIL);
  if (published) await publishSpace(h.db, r.userId, { requireVerified: false });
  return { id: r.userId, username };
}
beforeAll(async () => {
  h = await makeDb();
  await seedBase(h.db);
});
afterAll(() => h.close());

describe("Spaces en el sitemap", () => {
  it("solo los publicados que aceptaron aparecer en buscadores", async () => {
    const visible = await person();
    const borrador = await person(false);
    const privado = await person();
    await h.db.update(spaceProfiles).set({ privacy: { listed: false, showLocation: true, showJoined: true, showLinks: true, showFavorites: true, showFollows: true, showOnline: true } }).where(eq(spaceProfiles.userId, privado.id));
    const slugs = (await listSpaceSlugs(h.db)).map((s) => s.username);
    expect(slugs).toContain(visible.username);
    expect(slugs).not.toContain(borrador.username);
    expect(slugs).not.toContain(privado.username);
  });

  it("trae la fecha de actualización para lastModified", async () => {
    const [first] = await listSpaceSlugs(h.db);
    expect(first.updatedAt).toBeInstanceOf(Date);
  });
});
