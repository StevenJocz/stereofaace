import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbHandle } from "@/lib/db";
import { articleTags, articles, artists, categories, events, releases, tags } from "@/db/schema";
import { getHomeData } from "@/modules/content/service";
import { listAllReleases, listLatestReleases } from "@/modules/releases/service";
import { DEFAULT_SITE_SETTINGS } from "@/modules/settings/site";
import { homeSeo } from "@/lib/seo-copy";
import { splitOnAir } from "@/ui/radio/schedule-view";
import { makeDb } from "./helpers";

let h: DbHandle;
const NOW = new Date("2026-12-30T12:00:00Z");
const day = (n: number) => new Date(NOW.getTime() + n * 86_400_000);

beforeAll(async () => {
  h = await makeDb();
  const [cultura] = await h.db.insert(categories).values({ slug: "cultura", name: "Cultura" }).returning();
  const [indie] = await h.db.insert(categories).values({ slug: "indie", name: "Indie" }).returning();
  // Ocho recientes llenan carrusel y destacados; después vienen las que interesan aquí.
  for (let i = 1; i <= 8; i++) await h.db.insert(articles).values({ slug: `top-${i}`, title: `Top ${i}`, status: "published", publishedAt: day(-i / 10), coverUrl: "https://example.org/x.jpg", categoryId: indie.id });
  for (let i = 1; i <= 5; i++) await h.db.insert(articles).values({ slug: `cul-${i}`, title: `Cultura ${i}`, status: "published", publishedAt: day(-i), categoryId: cultura.id });
  const [co] = await h.db.insert(articles).values({ slug: "rock-paisa", title: "Rock paisa", status: "published", publishedAt: day(-30), categoryId: indie.id }).returning();
  const [no] = await h.db.insert(articles).values({ slug: "de-fuera", title: "De fuera", status: "published", publishedAt: day(-2), categoryId: indie.id }).returning();
  const [t1] = await h.db.insert(tags).values({ slug: "rock-colombiano", name: "rock colombiano" }).returning();
  const [t2] = await h.db.insert(tags).values({ slug: "calipso", name: "calipso" }).returning();
  await h.db.insert(articleTags).values([{ articleId: co.id, tagId: t1.id }, { articleId: no.id, tagId: t2.id }]);
  await h.db.insert(artists).values([
    { slug: "co-1", name: "Banda CO", country: "CO" },
    { slug: "us-1", name: "Banda US", country: "US" },
  ]);
  for (let i = 1; i <= 9; i++) await h.db.insert(events).values({ slug: `ev-${i}`, name: `Evento ${i}`, kind: "concierto", startsAt: day(i), city: "Bogotá", country: i === 8 ? "MX" : "CO", status: "published" });
  await h.db.insert(releases).values([
    { slug: "viejo", title: "Viejo", kind: "album", releasedAt: day(-90), status: "published" },
    { slug: "nuevo", title: "Nuevo", kind: "single", releasedAt: day(-1), status: "published" },
    { slug: "futuro-lejos", title: "Futuro lejos", kind: "album", releasedAt: day(60), status: "published" },
    { slug: "futuro-cerca", title: "Futuro cerca", kind: "album", releasedAt: day(5), status: "published" },
    { slug: "borrador", title: "Borrador", kind: "album", releasedAt: day(-1), status: "draft" },
  ]);
});
afterAll(async () => {
  await h.close();
});

const slugs = (xs: { slug: string }[]) => xs.map((x) => x.slug);

describe("secciones de la portada", () => {
  it("Cultura solo trae notas de su categoría, las más recientes primero", async () => {
    expect(slugs((await getHomeData(h.db, NOW)).cultura)).toEqual(["cul-1", "cul-2", "cul-3", "cul-4"]);
  });

  it("Hecho en Colombia toma etiquetas colombianas (no palabras parecidas), artistas del país y conciertos que no están en la agenda", async () => {
    const d = await getHomeData(h.db, NOW);
    expect(slugs(d.colombia.news)).toEqual(["rock-paisa"]);
    expect(slugs(d.colombia.artists)).toEqual(["co-1"]);
    expect(slugs(d.artists)).toEqual(["us-1", "co-1"]); // el repetido, al final
    expect(slugs(d.events)).toEqual(["ev-1", "ev-2", "ev-3", "ev-4", "ev-5", "ev-6"]);
    expect(slugs(d.colombia.events)).toEqual(["ev-7", "ev-9"]);
  });

  it("los lanzamientos de la portada van del más nuevo al más antiguo y solo se completan con próximos si faltan", async () => {
    expect(slugs(await listLatestReleases(h.db, 2, NOW))).toEqual(["nuevo", "viejo"]);
    expect(slugs(await listLatestReleases(h.db, 3, NOW))).toEqual(["nuevo", "viejo", "futuro-cerca"]);
  });

  it("la página de lanzamientos separa los que están por salir de los disponibles", async () => {
    const r = await listAllReleases(h.db, NOW);
    expect(slugs(r.upcoming)).toEqual(["futuro-cerca", "futuro-lejos"]);
    expect(slugs(r.released)).toEqual(["nuevo", "viejo"]);
  });
});

describe("título de la portada", () => {
  it("no repite la marca cuando la bajada ya empieza por el nombre", () => {
    const site = { ...DEFAULT_SITE_SETTINGS.site, tagline: "StereoFace | Radio en vivo", description: "x" };
    expect(homeSeo(site).title).toBe("StereoFace | Radio en vivo");
  });
});

describe("al aire ahora", () => {
  const it_ = (startsAt: string, endsAt: string) => ({ startsAt, endsAt });
  const madrugada = it_("2026-12-30T04:00:00.000Z", "2026-12-30T13:00:00.000Z");
  const siguiente = it_("2026-12-30T13:00:00.000Z", "2026-12-30T15:00:00.000Z");
  const tarde = it_("2026-12-30T18:00:00.000Z", "2026-12-30T20:00:00.000Z");
  it("reconoce un programa que empezó antes de medianoche y ordena los siguientes", () => {
    expect(splitOnAir([tarde, siguiente, madrugada], NOW.getTime())).toEqual({ current: madrugada, next: [siguiente, tarde] });
  });
  it("en el cambio de hora pasa al siguiente, y en un hueco no inventa programa", () => {
    expect(splitOnAir([madrugada, siguiente], Date.parse(siguiente.startsAt)).current).toEqual(siguiente);
    expect(splitOnAir([siguiente, tarde], Date.parse("2026-12-30T16:00:00Z")).current).toBeNull();
  });
});
