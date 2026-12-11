"use client";

import { useState } from "react";
import type { MessageReport } from "@/modules/chat/reports";
import type { TeamMember } from "@/modules/chat/moderation";
import type { Room } from "@/modules/chat/rooms";
import { postJson } from "@/ui/chat/chat-client";
import { Composer } from "@/ui/chat/Composer";
import { MessageList } from "@/ui/chat/MessageList";
import { ModBar, ROLE_LABEL } from "@/ui/chat/MessageMenu";
import { useChatStream } from "@/ui/chat/useChatStream";
import { Avatar } from "./Avatar";
import { ProfileSheet, type SheetTarget } from "./ProfileSheet";
import { Stories } from "./Stories";

export function RoomView({ room }: { room: Room }) {
  const { config, speakersOnly, viewer, me, messages, hasMore, gone, people, online, loadOlder, addLocal } = useChatStream(true, room.slug);
  const [person, setPerson] = useState<SheetTarget | null>(null);
  const [info, setInfo] = useState(false);
  const [copied, setCopied] = useState(false);

  if (gone) return <p className="salas-section" role="status">Esta sala ya no está disponible.</p>;

  const invite = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copia el enlace de la sala:", window.location.href);
    }
  };

  return (
    <div className="salas-room" data-info={info}>
      <div className="salas-chat">
        <header className="salas-head">
          <div className="min-w-0">
            <p className="mono text-accent-ink">
              {room.frequency}
              {online > 0 && ` · ${online} en línea`}
            </p>
            <h1 className="display-wide truncate">{room.title}</h1>
          </div>
          <div className="flex gap-2">
            <button type="button" className="btn !px-3 !py-1" onClick={() => void invite()}>
              {copied ? "Enlace copiado" : "Invitar"}
            </button>
            <button type="button" className="btn salas-info-toggle !px-3 !py-1" aria-expanded={info} onClick={() => setInfo(!info)}>
              {info ? "Chat" : "Sala"}
            </button>
          </div>
        </header>
        <Stories slug={room.slug} />
        {room.rules && (
          <p className="salas-pin">
            <span className="mono text-accent-ink">Fijado</span> {room.rules}
          </p>
        )}
        {config && !config.enabled ? (
          <p className="chat-off">El chat está en pausa. Vuelve cuando haya transmisión en vivo.</p>
        ) : (
          <>
            {me?.canModerate && <ModBar speakersOnly={speakersOnly} room={room.slug} />}
            <MessageList
              messages={messages}
              me={me}
              hasMore={hasMore}
              loadOlder={loadOlder}
              onPerson={(m) => setPerson({ messageId: m.id, nickname: m.nickname, role: m.role, mine: m.mine })}
            />
            <Composer room={room.slug} viewer={viewer} me={me} speakersOnly={speakersOnly} onSent={addLocal} placeholder={`Escribe en ${room.title}…`} />
          </>
        )}
      </div>

      <aside className="salas-side" aria-label="Sobre la sala">
        {room.description && (
          <>
            <h2 className="mono muted">Sobre la sala</h2>
            <p>{room.description}</p>
          </>
        )}
        <h2 className="mono muted">En línea</h2>
        {people.length === 0 && <p className="muted">Nadie visible todavía.</p>}
        <ul className="salas-people">
          {people.map((p, i) => {
            const content = (
              <>
                <Avatar nickname={p.nickname} url={p.avatarUrl} role={p.role} />
                <span className="min-w-0">
                  <span className={p.role ? `salas-name role-${p.role}` : "salas-name"}>{p.nickname}</span>
                  {p.role && <span className={`chat-role role-${p.role}`}>{ROLE_LABEL[p.role]}</span>}
                </span>
              </>
            );
            return (
              <li key={p.username ?? `${p.nickname}-${i}`}>
                {p.username ? (
                  <button type="button" onClick={() => setPerson({ username: p.username!, nickname: p.nickname, role: p.role })}>
                    {content}
                  </button>
                ) : (
                  <span>{content}</span>
                )}
              </li>
            );
          })}
        </ul>
        {me?.canModerate && <Reports slug={room.slug} />}
        {me && (me.role === "admin" || me.role === "boss") && <Team slug={room.slug} assignable={me.assignable} />}
      </aside>
      {person && <ProfileSheet key={person.messageId ?? person.username} target={person} signedIn={Boolean(viewer?.signedIn)} onClose={() => setPerson(null)} />}
    </div>
  );
}

/** Reportes abiertos de esta sala, para quien la modera. */
function Reports({ slug }: { slug: string }) {
  const [list, setList] = useState<MessageReport[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setError(null);
    const r = await fetch("/api/rooms/reports", { cache: "no-store" }).catch(() => null);
    if (!r?.ok) return setError("No se pudieron cargar los reportes.");
    setList(((await r.json()) as { reports: MessageReport[] }).reports.filter((x) => x.slug === slug));
  };
  const close = async (report: MessageReport, remove: boolean) => {
    if (remove) {
      const d = await postJson("/api/chat/moderate", { action: "delete", messageId: report.messageId });
      if (!d.ok) return setError(d.error);
    }
    const r = await postJson("/api/rooms/reports", { close: report.id });
    if (!r.ok) return setError(r.error);
    await load();
  };

  return (
    <section className="salas-tools">
      <button type="button" className="btn !px-3 !py-1" aria-expanded={list !== null} onClick={() => (list ? setList(null) : void load())}>
        Reportes
      </button>
      {list?.length === 0 && <p className="muted">No hay reportes pendientes.</p>}
      <ul className="salas-rows">
        {list?.map((r) => (
          <li key={r.id}>
            <span className="min-w-0">
              <strong>{r.nickname}</strong>: {r.body ?? "(GIF)"}
              <span className="mono muted block">{r.reason}{r.detail ? ` · ${r.detail}` : ""}</span>
            </span>
            <span className="flex gap-1">
              <button type="button" className="underline" onClick={() => void close(r, true)}>Borrar</button>
              <button type="button" className="underline" onClick={() => void close(r, false)}>Descartar</button>
            </span>
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="salas-error">{error}</p>}
    </section>
  );
}

/** Equipo de la sala: lo gestionan sus jefes y los administradores. */
function Team({ slug, assignable }: { slug: string; assignable: ("boss" | "moderator" | "speaker")[] }) {
  const [team, setTeam] = useState<TeamMember[] | null>(null);
  const [username, setUsername] = useState("");
  const [role, setRole] = useState<"boss" | "moderator" | "speaker">("moderator");
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    const r = await fetch(`/api/chat/moderate?room=${encodeURIComponent(slug)}&team=1`, { cache: "no-store" }).catch(() => null);
    if (!r?.ok) return setError("No se pudo cargar el equipo.");
    setTeam(((await r.json()) as { people: TeamMember[] }).people);
  };
  const set = async (who: { username: string } | { userId: string }, next: string | null) => {
    setError(null);
    const r = await postJson("/api/chat/moderate", { action: "role", role: next, room: slug, ...who });
    if (!r.ok) return setError(r.error);
    setUsername("");
    await load();
  };

  return (
    <section className="salas-tools">
      <button type="button" className="btn !px-3 !py-1" aria-expanded={team !== null} onClick={() => (team ? setTeam(null) : void load())}>
        Equipo de la sala
      </button>
      {team && (
        <>
          <ul className="salas-rows">
            {team.length === 0 && <li className="muted">Todavía no hay equipo.</li>}
            {team.map((p) => (
              <li key={p.id}>
                <span className="min-w-0">
                  <span className={`salas-name role-${p.role}`}>{p.nickname}</span>
                  <span className={`chat-role role-${p.role}`}>{ROLE_LABEL[p.role]}</span>
                </span>
                {assignable.includes(p.role) && (
                  <button type="button" className="underline" onClick={() => window.confirm(`¿Quitar el rango a ${p.nickname}?`) && void set({ userId: p.id }, null)}>
                    Quitar
                  </button>
                )}
              </li>
            ))}
          </ul>
          <form
            className="grid gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (username.trim()) void set({ username: username.trim() }, role);
            }}
          >
            <input className="input" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="@usuario" aria-label="@usuario a nombrar" maxLength={21} />
            <select className="input" value={role} onChange={(e) => setRole(e.target.value as typeof role)} aria-label="Rango">
              {assignable.map((r) => (
                <option key={r} value={r}>{ROLE_LABEL[r]}</option>
              ))}
            </select>
            <button type="submit" className="btn !px-3 !py-1">Nombrar</button>
          </form>
        </>
      )}
      {error && <p role="alert" className="salas-error">{error}</p>}
    </section>
  );
}
