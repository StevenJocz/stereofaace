import type { Metadata } from "next";
import Link from "next/link";
import { SITE_URL } from "@/lib/site";
import { SubmitForm } from "@/ui/submissions/SubmitForm";

export const metadata: Metadata = {
  title: "Envía tu música · StereoFace",
  description: "¿Tienes una banda o un proyecto emergente? Envía tu canción para sonar en StereoFace Radio.",
  alternates: { canonical: `${SITE_URL}/enviar-musica` },
};

const TAPE = ["Indie", "Electrónica", "Rock", "Under", "Bandas emergentes", "Tu canción al aire"];

export default function SubmitMusicPage() {
  return (
    <div className="sub-page">
      <div className="wrap pt-8">
        <nav aria-label="Migas de pan" className="mono text-muted">
          <Link href="/" className="hover:text-accent-ink">
            Inicio
          </Link>{" "}
          / Envía tu música
        </nav>
        <p className="sub-open mono">
          <i aria-hidden="true" /> Cabina abierta para bandas emergentes
        </p>
        <h1 className="display-up sub-title">
          Que tu ruido <em>suene aquí</em>
        </h1>
        <p className="mt-4 max-w-[52ch] text-[1.1rem]">
          Del cuarto de ensayo a la radio. Manda tu canción, la escuchamos y, si nos prende, suena en StereoFace y tu banda queda en nuestra sección de artistas.
        </p>
      </div>
      <div className="sub-tape" aria-hidden="true">
        <div>
          {[0, 1].map((copy) => (
            <span key={copy}>
              {TAPE.map((word) => (
                <b key={word}>{word} ✦</b>
              ))}
            </span>
          ))}
        </div>
      </div>
      <div className="wrap pb-24">
        <SubmitForm />
      </div>
    </div>
  );
}
