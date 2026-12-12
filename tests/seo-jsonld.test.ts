import { describe, expect, it } from "vitest";
import { breadcrumbLd, collectionPageLd, jsonLdString, organizationLd, profilePageLd, radioStationLd, siteGraph, websiteLd } from "@/lib/seo-jsonld";

const SITE = "https://stereoface.online";

describe("JSON-LD", () => {
  it("jsonLdString escapa «<» para que un texto no cierre el script", () => {
    expect(jsonLdString({ name: "</script><script>alert(1)</script>" })).not.toContain("</script>");
  });

  it("organización y sitio apuntan a la URL pública y llevan logo", () => {
    expect(organizationLd(SITE)).toMatchObject({ "@type": "Organization", url: SITE, logo: `${SITE}/brand/stereoface-logo.png` });
    expect(websiteLd(SITE)).toMatchObject({ "@type": "WebSite", url: SITE, inLanguage: "es" });
  });

  it("la radio es una RadioStation con su página y sin inventar la señal de audio", () => {
    const r = radioStationLd(SITE);
    expect(r).toMatchObject({ "@type": "RadioStation", url: `${SITE}/radio`, parentOrganization: { "@id": `${SITE}/#organization` } });
    expect(JSON.stringify(r)).not.toMatch(/stream|mp3|aac|\.m3u/i);
  });

  it("el grafo del sitio reúne organización, sitio y radio, enlazados por @id", () => {
    const g = siteGraph(SITE);
    expect(g["@context"]).toBe("https://schema.org");
    expect(g["@graph"].map((n) => n["@type"])).toEqual(["Organization", "WebSite", "RadioStation"]);
  });

  it("perfil de un Space: ProfilePage con la persona y sin datos que no se dieron", () => {
    const ld = profilePageLd(SITE, { username: "ana", displayName: "Ana", bio: null, avatarUrl: null, location: null, links: [] });
    expect(ld).toMatchObject({ "@type": "ProfilePage", url: `${SITE}/@ana`, mainEntity: { "@type": "Person", name: "Ana", alternateName: "@ana", url: `${SITE}/@ana` } });
    expect(ld.mainEntity).not.toHaveProperty("description");
    expect(ld.mainEntity).not.toHaveProperty("image");
    expect(ld.mainEntity).not.toHaveProperty("sameAs");
  });

  it("perfil con datos: bio, imagen y enlaces externos https como sameAs", () => {
    const ld = profilePageLd(SITE, { username: "ana", displayName: "Ana", bio: "DJ de Medellín", avatarUrl: "https://stereoface.online/a.jpg", location: "Medellín", links: ["https://soundcloud.com/ana", "javascript:alert(1)", "http://inseguro.example"] });
    expect(ld.mainEntity).toMatchObject({ description: "DJ de Medellín", image: "https://stereoface.online/a.jpg", homeLocation: { "@type": "Place", name: "Medellín" }, sameAs: ["https://soundcloud.com/ana"] });
  });

  it("migas de pan numeradas desde 1 y colección con sus elementos", () => {
    expect(breadcrumbLd([{ name: "Inicio", url: SITE }, { name: "Spaces", url: `${SITE}/spaces` }]).itemListElement.map((i: { position: number }) => i.position)).toEqual([1, 2]);
    expect(collectionPageLd({ name: "Spaces", url: `${SITE}/spaces`, description: "d" })).toMatchObject({ "@type": "CollectionPage", name: "Spaces", url: `${SITE}/spaces` });
  });
});
