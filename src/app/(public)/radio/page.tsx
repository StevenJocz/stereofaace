import type { Metadata } from "next";
import Link from "next/link";
import { SHARE_IMAGE, SITE_URL } from "@/lib/site";
import { SEO } from "@/lib/seo-copy";
import { breadcrumbLd, jsonLdString, radioStationLd } from "@/lib/seo-jsonld";

export const metadata: Metadata = {
  title: SEO.radio.title,
  description: SEO.radio.description,
  alternates: { canonical: `${SITE_URL}/radio` },
  openGraph: { url: `${SITE_URL}/radio`, title: SEO.radio.title, description: SEO.radio.description, images: [SHARE_IMAGE] },
  twitter: { title: SEO.radio.title, description: SEO.radio.description },
};

const ld = [
  { "@context": "https://schema.org", ...radioStationLd(SITE_URL) },
  breadcrumbLd([
    { name: "Inicio", url: SITE_URL },
    { name: "Radio", url: `${SITE_URL}/radio` },
  ]),
];

/** Página de la radio: texto para quien la busca. El reproductor está siempre abajo y suena sin salir de la página. */
export default function RadioPage() {
  return (
    <div className="wrap pt-8 pb-24">
      {ld.map((o, i) => (
        <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(o) }} />
      ))}
      <nav aria-label="Migas de pan" className="mono text-muted">
        <Link href="/" className="hover:text-accent-ink">
          Inicio
        </Link>{" "}
        / Radio
      </nav>
      <p className="mono mt-8 text-accent-ink">En vivo</p>
      <h1 className="display-up mt-2 text-[clamp(2.6rem,8vw,6.5rem)] leading-[0.9]">StereoFace Radio</h1>
      <p className="mt-4 max-w-[62ch] text-muted">
        Radio online en vivo de música electrónica, indie y underground. Dale play al reproductor de abajo: suena gratis y no se corta mientras navegas por el sitio.
      </p>
      <div className="mt-10 grid max-w-[62ch] gap-8">
        <section aria-labelledby="r-programas">
          <h2 id="r-programas" className="display-up text-[1.6rem]">
            Programas y parrilla
          </h2>
          <p className="mt-2 text-muted">
            Cada programa tiene quien lo hace y su horario. Mira <Link href="/programas" className="underline">los programas de la radio</Link> y qué viene en la{" "}
            <Link href="/agenda" className="underline">agenda de eventos</Link>.
          </p>
        </section>
        <section aria-labelledby="r-envia">
          <h2 id="r-envia" className="display-up text-[1.6rem]">
            ¿Tienes una banda?
          </h2>
          <p className="mt-2 text-muted">
            <Link href="/enviar-musica" className="underline">Envía tu música</Link>. La escuchamos y, si entra en la programación, suena en StereoFace Radio.
          </p>
        </section>
        <section aria-labelledby="r-chat">
          <h2 id="r-chat" className="display-up text-[1.6rem]">
            Chatea mientras escuchas
          </h2>
          <p className="mt-2 text-muted">
            Entra a las <Link href="/salas" className="underline">salas de chat</Link> para conocer gente y hacer amigos con tu mismo gusto musical, y pídele canciones al DJ desde el reproductor.
          </p>
        </section>
        <section aria-labelledby="r-spaces">
          <h2 id="r-spaces" className="display-up text-[1.6rem]">
            Tu perfil musical
          </h2>
          <p className="mt-2 text-muted">
            Crea tu <Link href="/spaces" className="underline">Space</Link>, tu perfil musical personalizable, y descubre a otros oyentes de la comunidad StereoFace.
          </p>
        </section>
      </div>
    </div>
  );
}
