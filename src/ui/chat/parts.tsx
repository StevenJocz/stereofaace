/** Piezas pequeñas que comparten el panel flotante y las salas. */

/** Chulo de verificado junto al nombre. */
export function Check() {
  return (
    <svg className="chat-check" width="13" height="13" viewBox="0 0 24 24" aria-label="Cuenta verificada" role="img">
      <circle cx="12" cy="12" r="10.5" fill="currentColor" />
      <path d="m7.5 12.3 3 3 6-6.3" fill="none" stroke="#07080a" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Quien no tiene cuenta puede leer, pero para escribir o pedir canciones debe registrarse (gratis) o entrar. */
export function AuthGate({ what }: { what: string }) {
  return (
    <div className="chat-gate" role="note">
      <p className="chat-gate-title">Necesitas una cuenta</p>
      <p className="chat-gate-text">Para {what} regístrate gratis: obtienes tu propio Space y tu nombre en la radio.</p>
      <div className="flex flex-wrap gap-2">
        <a href="/spaces/registro" className="btn btn-accent !px-3 !py-2">
          Crear mi Space — gratis
        </a>
        <a href="/spaces/entrar" className="btn !px-3 !py-2">
          Ya tengo cuenta
        </a>
      </div>
    </div>
  );
}

/** «Participas como @usuario · Mi Space». */
export function AsLine({ nickname }: { nickname: string }) {
  return (
    <p className="mono muted text-[0.6rem]">
      Participas como <strong className="text-fg">{nickname}</strong> ·{" "}
      <a href="/spaces/editar" className="underline">
        Mi Space
      </a>
    </p>
  );
}
