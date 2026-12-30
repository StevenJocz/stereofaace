import { DEFAULT_SITE_SETTINGS, type SiteSettings } from "@/modules/settings/site";

/**
 * Títulos y descripciones pensados para lo que la gente escribe en el buscador: «radio en vivo», «radio online»,
 * «salas de chat», «conocer gente», «hacer amigos», «perfil musical», «música electrónica / indie». Solo dicen lo que el sitio
 * hace de verdad. Son frases de uso común, no cifras de búsqueda medidas: el volumen real se mide en Search Console (ver SEO.md).
 * Títulos ≤ 65 caracteres y descripciones ≤ 160 para que no se corten en los resultados.
 */
export const SEO = {
  home: {
    title: "StereoFace · Radio en vivo, chat y amigos por la música",
    description: "Escucha radio en vivo de música electrónica e indie, chatea en salas gratis, haz amigos y crea tu Space, tu perfil musical. Únete a la comunidad StereoFace.",
  },
  radio: {
    title: "StereoFace Radio · Radio online en vivo de electrónica e indie",
    description: "Escucha StereoFace Radio en vivo y gratis desde donde estés: música electrónica, indie y underground, programas, chat con oyentes y pedidos de canciones.",
  },
  salas: {
    title: "Salas de chat gratis para conocer gente y hacer amigos",
    description: "Entra a las salas de chat de StereoFace: conversa en vivo, conoce gente, haz amigos y comparte tu música con la comunidad electrónica e indie.",
  },
  spaces: {
    title: "StereoFace Spaces · Crea tu perfil musical y conoce gente",
    description: "Crea tu Space, un perfil musical personalizable y gratis. Descubre perfiles, sigue a otros fans de la electrónica y el indie y haz amigos con tu mismo gusto.",
  },
  programas: {
    title: "Programas de radio de música electrónica e indie · StereoFace",
    description: "Los programas de StereoFace Radio: quién los hace, de qué van y cuándo salen al aire. Sets, escenas y voces de la música electrónica, indie y underground.",
  },
} as const;

/** La portada usa el texto pensado para búsquedas salvo que el equipo haya escrito el suyo en los ajustes del sitio. */
export function homeSeo(site: SiteSettings["site"]): { title: string; description: string } {
  const d = DEFAULT_SITE_SETTINGS.site;
  if (site.tagline === d.tagline && site.description === d.description && site.name === d.name) return SEO.home;
  // Si la bajada ya empieza por el nombre («StereoFace | Radio…») es el título completo: no se repite la marca.
  if (site.tagline.toLowerCase().startsWith(site.name.toLowerCase())) return { title: site.tagline, description: site.description };
  // «Nombre — bajada»: la bajada va en minúscula tras la raya, como siempre.
  const tail = site.tagline ? ` — ${site.tagline.charAt(0).toLowerCase()}${site.tagline.slice(1)}` : "";
  return { title: `${site.name}${tail}`, description: site.description };
}
