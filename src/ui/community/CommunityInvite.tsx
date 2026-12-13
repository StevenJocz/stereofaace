import Link from "next/link";
import "./community.css";

/**
 * Invitaciones a las salas de chat. Sin cifras de gente conectada: en una comunidad que empieza serían pequeñas o habría
 * que inventarlas.
 */

/** Franja de la portada: «Únete a la comunidad». */
export function CommunityBanner({ signedIn }: { signedIn: boolean }) {
  return (
    <section aria-labelledby="comunidad-h" className="wrap mt-10">
      <div className="cm-banner">
        <p className="cm-ghost" aria-hidden="true">
          COMUNIDAD
        </p>
        <div className="cm-copy">
          <p className="mono flex items-center gap-2 text-accent-ink">
            <span aria-hidden="true" className="live-dot" />
            Salas en vivo
          </p>
          <h2 id="comunidad-h" className="display-wide mt-2 text-[clamp(1.5rem,4vw,2.6rem)] leading-none">
            Únete a la comunidad StereoFace
          </h2>
          <p className="muted mt-2 max-w-[52ch]">Chatea mientras suena la radio, conoce gente con tu mismo gusto musical y comparte lo que estás escuchando.</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Link href="/salas" className="btn btn-accent cm-cta">
              Entrar al chat
            </Link>
            {!signedIn && (
              <Link href="/spaces/registro" className="btn">
                Crear mi cuenta gratis
              </Link>
            )}
          </div>
        </div>
        <ChatArt />
      </div>
    </section>
  );
}

const PERSON = (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
    <circle cx="12" cy="8" r="4" />
    <path d="M4 21a8 8 0 0 1 16 0z" />
  </svg>
);

const BUBBLES = [
  { text: "¿Qué suena ahora? 🎧", color: "#38bdf8", mine: false },
  { text: "¡Temazo! 🔥", color: "#b6ff3c", mine: true },
  { text: "Este va para mi playlist 💜", color: "#f472b6", mine: false },
  { text: "¿Alguien más escuchando? 👋", color: "#a78bfa", mine: false },
  { text: "¡Aquí, súbele! 🔊", color: "#b6ff3c", mine: true },
  { text: "Pidan la próxima 🎶", color: "#fbbf24", mine: false },
];

/** Ilustración de una conversación. Es decorativa: sin nombres ni cifras, para no aparentar gente que no está. */
function ChatArt() {
  return (
    <div className="cm-chat" aria-hidden="true">
      <div className="cm-feed">
        <div className="cm-track">
          {[0, 1].map((copy) =>
            BUBBLES.map((b) => (
              <div key={`${copy}-${b.text}`} className={b.mine ? "cm-msg cm-mine" : "cm-msg"} style={{ ["--c" as string]: b.color }}>
                <span className="cm-avatar">{PERSON}</span>
                <span className="cm-bubble">{b.text}</span>
              </div>
            )),
          )}
        </div>
      </div>
      <div className="cm-row" style={{ ["--c" as string]: "#a78bfa" }}>
        <span className="cm-avatar">{PERSON}</span>
        <span className="cm-typing">
          <i />
          <i />
          <i />
        </span>
      </div>
      <span className="cm-note">♪</span>
      <span className="cm-note">♫</span>
    </div>
  );
}

/** Recuadro dentro de la sección de Spaces. */
export function CommunityInvite() {
  return (
    <Link href="/salas" className="group mt-5 flex max-w-[30rem] items-center gap-4 rounded-2xl border border-line bg-panel p-4 transition-colors hover:border-accent-ink">
      <span aria-hidden="true" className="live-dot shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block font-bold">La comunidad está en el chat</span>
        <span className="muted block text-[0.9rem]">Entra a las salas sin registrarte y participa en la conversación.</span>
      </span>
      <span className="mono shrink-0 text-accent-ink">Entrar →</span>
    </Link>
  );
}
