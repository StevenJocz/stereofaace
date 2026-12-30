import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { getDb } from "@/lib/db";
import { SHARE_IMAGE, SITE_URL } from "@/lib/site";
import { listAllReleases, type ReleaseCard } from "@/modules/releases/service";
import { ReleaseCardView } from "@/ui/ReleaseCardView";

const title = "Lanzamientos · StereoFace";
const description = "Álbumes, EP, singles y sets de electrónica, indie y rock: lo último que salió y lo que está por salir, con carátula, ficha y reproductor oficial.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/lanzamientos` },
  openGraph: { url: `${SITE_URL}/lanzamientos`, title, description, images: [SHARE_IMAGE] },
};

function Group({ id, title, items }: { id: string; title: string; items: ReleaseCard[] }) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby={id} className="mt-12">
      <h2 id={id} className="display t-m border-b border-line pb-3">
        {title}
      </h2>
      <ul className="mt-6 grid grid-cols-2 gap-x-5 gap-y-10 md:grid-cols-3 lg:grid-cols-4">
        {items.map((r) => (
          <li key={r.id}>
            <ReleaseCardView r={r} />
          </li>
        ))}
      </ul>
    </section>
  );
}

async function Releases() {
  await connection();
  const { upcoming, released } = await listAllReleases(await getDb());
  if (upcoming.length + released.length === 0) return <p className="mt-10 text-muted">Todavía no hay lanzamientos publicados.</p>;
  return (
    <>
      <Group id="por-salir" title="Por salir" items={upcoming} />
      <Group id="ya-disponibles" title="Ya disponibles" items={released} />
    </>
  );
}

export default function ReleasesIndexPage() {
  return (
    <div className="wrap pt-8 pb-24">
      <nav aria-label="Migas de pan" className="mono text-muted">
        <Link href="/" className="hover:text-accent-ink">
          Inicio
        </Link>{" "}
        / Lanzamientos
      </nav>
      <h1 className="display mt-6 text-[clamp(2rem,6vw,5.5rem)]">Lanzamientos</h1>
      <p className="mt-4 max-w-[60ch] text-muted">Entra a cada uno para ver su ficha y escucharlo en el reproductor oficial.</p>
      <Suspense fallback={<div className="h-[50vh]" aria-busy="true" />}>
        <Releases />
      </Suspense>
    </div>
  );
}
