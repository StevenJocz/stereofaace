import Link from "next/link";
import { RELEASE_KIND_LABEL } from "@/lib/labels";
import { formatShortDate } from "@/lib/time";
import type { ReleaseCard } from "@/modules/releases/service";
import { Art } from "./Art";

/** Tarjeta de un lanzamiento con su carátula (o ilustración) que lleva a la ficha. */
export function ReleaseCardView({ r }: { r: ReleaseCard }) {
  const art = r.coverArt ?? { scene: "vinyl" as const, tone: "acid" as const, seed: 5 };
  return (
    <article className="hover-host relative">
      <div className="relative aspect-square overflow-hidden rounded-[12px] border border-line bg-panel">
        {r.coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- carátula propia servida por /media
          <img src={r.coverUrl} alt={`Carátula de ${r.title}`} className="size-full object-cover" loading="lazy" />
        ) : (
          <Art scene={art.scene} tone={art.tone} seed={art.seed} />
        )}
        <span className="tag tag-fill absolute left-2 top-2 z-10">{RELEASE_KIND_LABEL[r.kind]}</span>
        {r.isDemo && <span className="tag tag-demo absolute right-2 top-2 z-10">Demo</span>}
      </div>
      <h3 className="mt-3 text-[1.1rem] font-bold leading-tight">
        <Link href={`/lanzamientos/${r.slug}`} className="stretch">
          <span className="sweep">{r.title}</span>
        </Link>
      </h3>
      {r.artistNames.length > 0 && <p>{r.artistNames.join(", ")}</p>}
      <p className="mono muted">{formatShortDate(r.releasedAt)}</p>
    </article>
  );
}
