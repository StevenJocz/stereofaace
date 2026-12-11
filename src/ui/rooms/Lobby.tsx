"use client";

import Link from "next/link";
import { useState } from "react";
import { useStationTracks } from "@/ui/radio/useStationTracks";
import { Avatar } from "./Avatar";
import { ProfileSheet, type SheetTarget } from "./ProfileSheet";
import { useLobby } from "./Shell";

export function LobbyView() {
  const lobby = useLobby();
  const playing = useStationTracks(true)?.nowPlaying ?? null;
  const [person, setPerson] = useState<SheetTarget | null>(null);
  return (
    <div className="salas-scroll">
      <header className="salas-hero">
        <p className="mono text-accent-ink">Salas · en directo</p>
        <h1 className="display-wide">Sintoniza tu gente</h1>
        <p className="muted">Elige una frecuencia y entra a la conversación.</p>
        {playing && (
          <div className="salas-onair">
            <div className="min-w-0 flex-1">
              <p className="mono text-accent-ink">Suena ahora</p>
              <p className="truncate font-bold">{playing.title}</p>
              {playing.artist && <p className="muted truncate">{playing.artist}</p>}
            </div>
            <Link href="/salas/general" className="btn btn-accent">
              Comentar en General
            </Link>
          </div>
        )}
      </header>

      {lobby && !lobby.enabled && <p role="status" className="salas-section">El chat está en pausa. Las salas se abren cuando haya transmisión en vivo.</p>}

      <section className="salas-section" aria-labelledby="frecuencias-h">
        <h2 id="frecuencias-h" className="mono muted">Salas</h2>
        {!lobby && <p className="mono muted mt-3">Cargando…</p>}
        <ul className="salas-cards">
          {lobby?.rooms.map((r) => (
            <li key={r.id}>
              <Link href={`/salas/${r.slug}`} className="salas-card">
                <span className="mono text-accent-ink">
                  {r.frequency}
                  {r.online > 0 && ` · ${r.online} en línea`}
                </span>
                <span className="display-wide salas-card-title">{r.title}</span>
                {r.description && <span className="muted">{r.description}</span>}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {lobby && lobby.following.length > 0 && (
        <section className="salas-section" aria-labelledby="siguiendo-h">
          <h2 id="siguiendo-h" className="mono muted">Personas que sigues, en línea</h2>
          <ul className="mt-3 flex flex-wrap gap-2">
            {lobby.following.map((p) => (
              <li key={p.username}>
                <button type="button" className="salas-chip" onClick={() => setPerson({ username: p.username!, nickname: p.nickname, role: p.role })}>
                  <Avatar nickname={p.nickname} url={p.avatarUrl} role={p.role} />
                  {p.nickname}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {person && <ProfileSheet key={person.username} target={person} signedIn onClose={() => setPerson(null)} />}
    </div>
  );
}
