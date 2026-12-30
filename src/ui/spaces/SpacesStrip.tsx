import Link from "next/link";

/** Franja breve de la portada que invita a crear un Space. La red completa de perfiles vive en /spaces. */
export function SpacesStrip({ signedIn }: { signedIn: boolean }) {
  const cta = signedIn ? { href: "/spaces/editar", label: "Ir a mi Space" } : { href: "/spaces/registro", label: "Crear mi Space gratis" };
  return (
    <section id="spaces" aria-labelledby="spaces-h" className="wrap mt-16 scroll-mt-24">
      <div className="panel flex flex-wrap items-center justify-between gap-5 p-6 md:p-8">
        <div className="min-w-0 flex-[1_1_20rem]">
          <p className="mono text-accent-ink">StereoFace Spaces</p>
          <h2 id="spaces-h" className="display-up mt-1 text-[clamp(1.4rem,3vw,2.2rem)] leading-none">
            Tu espacio. Tu sonido.
          </h2>
          <p className="muted mt-2 max-w-[52ch]">Un perfil propio con tus géneros, tus artistas y la radio como banda sonora.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link href={cta.href} className="btn btn-accent">
            {cta.label}
          </Link>
          <Link href="/spaces" className="btn">
            Explorar Spaces
          </Link>
        </div>
      </div>
    </section>
  );
}
