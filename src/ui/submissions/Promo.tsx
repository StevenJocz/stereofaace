import Link from "next/link";
import { Disc } from "./Disc";
import { Halo } from "@/ui/chat/Halo";
import "./submit.css";

/** Franja de la portada que invita a bandas y artistas a mandar su canción. */
export function Promo() {
  return (
    <section aria-labelledby="envia-h" className="wrap">
      <div className="sub-promo">
        <div className="sub-promo-text">
          <p className="sub-open mono">
            <i aria-hidden="true" /> Cabina abierta
          </p>
          <h2 id="envia-h" className="display-up sub-promo-title">
            Que tu ruido <em>suene aquí</em>
          </h2>
          <p>¿Tienes banda o proyecto? Manda tu canción: si nos prende, suena en StereoFace Radio y entras a nuestra sección de artistas.</p>
          <Link href="/enviar-musica" className="sub-go">
            <span>Envía tu canción</span>
          </Link>
        </div>
        <Halo pad={44} className="sub-halo">
          <Disc photo={null} spinning />
        </Halo>
      </div>
    </section>
  );
}
