/** Datos estructurados (schema.org) del sitio. Solo se declara lo que existe de verdad: nada de señales de audio, valoraciones ni datos inventados. */

type Json = Record<string, unknown>;

/** Serializa para un <script type="application/ld+json">: «<» escapado para que ningún texto cierre la etiqueta. */
export const jsonLdString = (o: unknown): string => JSON.stringify(o).replace(/</g, "\\u003c");

const https = (u: string) => {
  try {
    return new URL(u).protocol === "https:";
  } catch {
    return false;
  }
};

export const LOGO_PATH = "/brand/stereoface-logo.png";

export const organizationLd = (site: string): Json => ({
  "@type": "Organization",
  "@id": `${site}/#organization`,
  name: "StereoFace",
  url: site,
  logo: `${site}${LOGO_PATH}`,
  description: "Comunidad, radio en vivo y cultura electrónica, indie y underground: StereoFace Radio, StereoFace Spaces y las salas de chat.",
});

export const websiteLd = (site: string): Json => ({
  "@type": "WebSite",
  "@id": `${site}/#website`,
  name: "StereoFace",
  url: site,
  inLanguage: "es",
  publisher: { "@id": `${site}/#organization` },
});

export const radioStationLd = (site: string): Json => ({
  "@type": "RadioStation",
  "@id": `${site}/radio#radio`,
  name: "StereoFace Radio",
  url: `${site}/radio`,
  description: "Radio en vivo de música electrónica, indie y cultura underground, con programas, chat y pedidos de canciones.",
  inLanguage: "es",
  logo: `${site}${LOGO_PATH}`,
  parentOrganization: { "@id": `${site}/#organization` },
});

/** Todo lo que describe al sitio entero, en un solo grafo para el layout raíz. */
export const siteGraph = (site: string) => ({
  "@context": "https://schema.org" as const,
  "@graph": [organizationLd(site), websiteLd(site), radioStationLd(site)] as Json[],
});

export type ProfileLdInput = { username: string; displayName: string; bio: string | null; avatarUrl: string | null; location: string | null; links: string[] };

export function profilePageLd(site: string, p: ProfileLdInput) {
  const url = `${site}/@${p.username}`;
  const sameAs = p.links.filter((l) => https(l));
  const person: Json = {
    "@type": "Person",
    name: p.displayName,
    alternateName: `@${p.username}`,
    url,
    ...(p.bio ? { description: p.bio } : {}),
    ...(p.avatarUrl ? { image: p.avatarUrl } : {}),
    ...(p.location ? { homeLocation: { "@type": "Place", name: p.location } } : {}),
    ...(sameAs.length ? { sameAs } : {}),
  };
  return { "@context": "https://schema.org" as const, "@type": "ProfilePage", url, isPartOf: { "@id": `${site}/#website` }, mainEntity: person };
}

export const breadcrumbLd = (items: { name: string; url: string }[]) => ({
  "@context": "https://schema.org" as const,
  "@type": "BreadcrumbList",
  itemListElement: items.map((it, i) => ({ "@type": "ListItem", position: i + 1, name: it.name, item: it.url })),
});

export const collectionPageLd = (p: { name: string; url: string; description: string }) => ({
  "@context": "https://schema.org" as const,
  "@type": "CollectionPage",
  name: p.name,
  url: p.url,
  description: p.description,
  inLanguage: "es",
});
