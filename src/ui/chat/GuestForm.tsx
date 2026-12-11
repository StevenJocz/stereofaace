"use client";

import { useState } from "react";
import { postJson } from "./chat-client";

/** Entrar al chat sin cuenta: se elige un nombre libre (que nadie use). Texto solamente. */
export function GuestForm() {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const enter = async () => {
    setBusy(true);
    setError(null);
    const r = await postJson("/api/chat/guest", { nickname: name });
    if (!r.ok) {
      setBusy(false);
      return setError(r.error);
    }
    // La conexión en vivo se abre de nuevo ya como invitado.
    window.location.reload();
  };

  return (
    <form
      className="chat-guest"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) void enter();
      }}
    >
      <p className="chat-guest-title">Entra al chat como invitado</p>
      <p className="chat-guest-text">Elige un nombre y escribe al instante. Para enviar imágenes, notas de voz, videos o dibujos necesitas una cuenta gratis.</p>
      <div className="chat-guest-row">
        <input className="chat-guest-input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Tu nombre en el chat" aria-label="Nombre de invitado" autoComplete="nickname" />
        <button type="submit" className="btn btn-accent !px-4 !py-2" disabled={busy || !name.trim()}>
          {busy ? "Entrando…" : "Entrar"}
        </button>
      </div>
      {error && (
        <p role="alert" className="mono text-[0.68rem] text-[#ff8a8a]">
          {error}
        </p>
      )}
      <p className="chat-guest-links">
        ¿Ya tienes cuenta? <a href="/spaces/entrar">Entrar</a> · <a href="/spaces/registro">Crear mi Space gratis</a>
      </p>
    </form>
  );
}
