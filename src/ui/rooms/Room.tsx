"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { postJson } from "@/ui/chat/chat-client";
import type { Room } from "@/modules/chat/rooms";
import { Composer } from "@/ui/chat/Composer";
import { AsLine } from "@/ui/chat/parts";
import { FloatingNotes } from "@/ui/community/FloatingNotes";
import { MessageList } from "@/ui/chat/MessageList";
import { ModBar } from "@/ui/chat/MessageMenu";
import { useChatStream } from "@/ui/chat/useChatStream";
import { ProfileSheet, type SheetTarget } from "./ProfileSheet";
import { useLobby } from "./Shell";
import { Stories } from "./Stories";
import { PeopleList } from "./PeopleList";
import { Ticker } from "./Ticker";
import { useNarrow } from "./use-narrow";
import { RoomIcon, roomLook } from "./roomLook";
import { StatusPicker, usePresenceStatus } from "./Status";
import { CameraRequests, FloatingCameras, useCameras, usePublishCamera } from "./Cameras";

export function RoomView({ room }: { room: Room }) {
  const { config, speakersOnly, viewer, me, messages, hasMore, gone, full, notices, camerasTick, buzz, people, online, loadOlder, addLocal } = useChatStream(true, room.slug);
  const cameras = useCameras(room.slug, Boolean(viewer?.signedIn || viewer?.guest), camerasTick);
  const selfTrack = usePublishCamera(room.slug, cameras.state.on, cameras.act, cameras.fail);
  const [person, setPerson] = useState<SheetTarget | null>(null);
  const [info, setInfo] = useState(false);
  const [tab, setTab] = useState<"users" | "friends" | "rooms">("users");
  const lobby = useLobby();
  const narrow = useNarrow();
  const [infoOpen, setInfoOpen] = useState<string | null>(null);

  const presence = usePresenceStatus(room.slug, Boolean(viewer?.signedIn && !viewer.guest));
  // Zumbido recibido: la sala tiembla un instante y se avisa quién fue (sin temblor si se pidió reducir el movimiento).
  const [shaking, setShaking] = useState(false);
  const [buzzNote, setBuzzNote] = useState<string | null>(null);
  useEffect(() => {
    if (!buzz) return;
    setShaking(true);
    setBuzzNote(`${buzz.name} te envió un zumbido`);
    const a = setTimeout(() => setShaking(false), 800);
    const b = setTimeout(() => setBuzzNote(null), 4000);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
  }, [buzz]);
  const sendBuzz = viewer?.signedIn && !viewer.guest ? async (username: string): Promise<string | null> => {
    const r = await postJson("/api/chat/buzz", { room: room.slug, username });
    return r.ok ? null : r.error;
  } : undefined;
  // Cuentas e invitados con nombre piden cámaras; nunca la propia (el servidor lo vuelve a validar).
  const askCamera = viewer?.signedIn || viewer?.guest ? (username: string) => void cameras.act({ action: "request", username }) : undefined;

  if (full)
    return (
      <p className="salas-section" role="status">
        Esta sala está llena (100 personas). <button type="button" className="btn !px-3 !py-1" onClick={() => window.location.reload()}>Volver a intentar</button> o <Link href="/salas">elige otra sala</Link>.
      </p>
    );
  if (gone) return <p className="salas-section" role="status">Esta sala ya no está disponible.</p>;

  return (
    <div className="salas-room" data-info={info} data-buzz={shaking || undefined}>
      <div className="salas-chat">
        <header className="salas-head">
          <div className="salas-head-title min-w-0" style={{ ["--room" as string]: roomLook(room.slug).color, ["--room-icon" as string]: "2.2rem" }}>
            <RoomIcon slug={room.slug} />
            <h1 className="display-wide truncate">{room.title}</h1>
          </div>
          <div className="salas-head-actions">
            {!narrow && viewer?.signedIn && !viewer.guest && viewer.nickname && (
              <div className="salas-head-as">
                <AsLine nickname={viewer.nickname} />
              </div>
            )}
            {viewer?.signedIn && !viewer.guest && <StatusPicker value={presence.status} onChange={presence.setStatus} />}
            {viewer?.signedIn && !viewer.guest && (
              <button type="button" className="btn !px-3 !py-1" aria-pressed={cameras.state.on} aria-label={cameras.state.on ? "Apagar cámara" : "Encender cámara"} title="Transmite tu cámara a quien tú aceptes. Puedes apagarla cuando quieras." onClick={() => void cameras.act({ action: cameras.state.on ? "off" : "on" })}>
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d={cameras.state.on ? "M16 16v1a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2m6 0h2a2 2 0 0 1 2 2v3l6-3v10M2 2l20 20" : "M2 7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2zM16 10l6-3v10l-6-3"} />
                </svg>
                <span className="salas-wide">{cameras.state.on ? "Apagar " : "Encender "}</span>
                <span className="salas-cam-word">cámara</span>
              </button>
            )}
            <button type="button" className="btn salas-info-toggle !px-3 !py-1" aria-expanded={info} onClick={() => setInfo(!info)}>
              {info ? "Chat" : <><span className="salas-wide">Sala</span><span className="salas-narrow">Gente{online > 0 && ` ${online}`}</span></>}
            </button>
          </div>
        </header>
        {/* En móvil, cambiar de sala está siempre a un toque. */}
        <nav className="salas-switch" aria-label="Cambiar de sala">
          <Link href="/salas">
            <span>
              <i aria-hidden="true">
                <svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
                  <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />
                </svg>
              </i>
              Todas
            </span>
          </Link>
          {lobby?.rooms.map((r) => (
            <Link key={r.id} href={`/salas/${r.slug}`} aria-current={r.slug === room.slug ? "page" : undefined} style={{ ["--room" as string]: roomLook(r.slug).color }}>
              <span>
                <i aria-hidden="true">{roomLook(r.slug).icon}</i>
                {r.title}
                {r.online > 0 && <span className="salas-count">{r.online}</span>}
              </span>
            </Link>
          ))}
        </nav>
        {narrow && <Stories slug={room.slug} />}
        {buzzNote && <p className="salas-buzz-note" role="status">{buzzNote}</p>}
        <CameraRequests cameras={cameras} />
        <FloatingCameras cameras={cameras} room={room.slug} selfTrack={selfTrack} />
        <Ticker rules={room.rules} pinned={room.pinned} announcements={messages.filter((m) => m.kind === "announcement" && m.body).slice(-5)} />
        {config && !config.enabled ? (
          <p className="chat-off">El chat está en pausa. Vuelve cuando haya transmisión en vivo.</p>
        ) : (
          <>
            {me?.canModerate && <ModBar speakersOnly={speakersOnly} room={room.slug} />}
            <div className="salas-feed">
              <FloatingNotes />
              <MessageList
                notices={notices}
                roomTitle={room.title}
                // Los anuncios van en la cinta de arriba, no en la conversación.
                messages={messages.filter((m) => m.kind !== "announcement")}
                me={me}
                hasMore={hasMore}
                loadOlder={loadOlder}
                onPerson={(m) => setPerson({ messageId: m.id, nickname: m.nickname, role: m.role, mine: m.mine, guest: m.guest })}
              />
            </div>
            <Composer room={room.slug} viewer={viewer} me={me} speakersOnly={speakersOnly} onSent={addLocal} hideAs={!narrow} placeholder={`Escribe en ${room.title}…`} />
          </>
        )}
      </div>

      <aside className="salas-side" aria-label="Personas y salas">
        <div role="tablist" aria-label="Panel de la sala" className="salas-tabs">
          {(
            [
              ["users", "Usuarios", online, "var(--accent)", "M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0"],
              ["friends", "Amigos", lobby?.following.length ?? 0, "#ff5fa2", "M12 20s-8-4.6-8-10.500A4.500 4.500 0 0 1 12 6.600a4.500 4.500 0 0 1 8 2.900C20 15.400 12 20 12 20z"],
              ["rooms", "Salas", lobby?.rooms.length ?? 0, "#4fd1ff", "M5 9h15M4 15h15M10 4 8 20M16 4l-2 16"],
            ] as const
          ).map(([id, label, n, color, icon]) => (
            <button key={id} style={{ ["--cover" as string]: color }} role="tab" type="button" id={`tab-${id}`} aria-selected={tab === id} aria-controls="salas-panel" onClick={() => setTab(id)}>
              <span>
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d={icon} />
                </svg>
                {label}
                {n > 0 && <span className="salas-count">{n}</span>}
              </span>
            </button>
          ))}
        </div>
        {/* En pantalla ancha las historias van encima de la gente; en móvil este panel está oculto. */}
        {!narrow && <Stories slug={room.slug} />}
        <div id="salas-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
          {tab === "users" && (
            <>
              {people.length === 0 && <p className="muted">Nadie visible todavía.</p>}
              <PeopleList people={people} onPick={setPerson} onAskCamera={askCamera} />
            </>
          )}
          {tab === "friends" &&
            (!viewer?.signedIn ? (
              <p className="muted">Entra a tu cuenta para ver a las personas que sigues.</p>
            ) : lobby && lobby.following.length === 0 ? (
              <p className="muted">Ninguna persona que sigues está en línea.</p>
            ) : (
              <PeopleList people={lobby?.following ?? []} onPick={setPerson} onAskCamera={askCamera} />
            ))}
          {tab === "rooms" && (
            <ul className="salas-cards">
              {lobby?.rooms.map((r) => (
                <li key={r.id} className="salas-card" aria-current={r.slug === room.slug ? "true" : undefined}>
                  <span className="salas-card-badge mono" style={{ color: roomLook(r.slug).color }} aria-hidden="true">{r.frequency ?? r.title.slice(0, 2).toUpperCase()}</span>
                  <div className="min-w-0 flex-1">
                    <h3 className="salas-card-title">{r.title}</h3>
                    {r.description && <p className="salas-card-desc">{r.description}</p>}
                    {infoOpen === r.id && <p className="salas-card-info">{r.rules ?? "Esta sala no tiene reglas fijadas."}</p>}
                    <div className="salas-card-actions">
                      {r.slug === room.slug ? (
                        <span className="btn btn-accent !px-3 !py-1 !text-[0.66rem]" aria-disabled="true">Aquí</span>
                      ) : (
                        <Link href={`/salas/${r.slug}`} className="btn btn-accent !px-3 !py-1 !text-[0.66rem]">Entrar</Link>
                      )}
                      <button type="button" className="btn !px-3 !py-1 !text-[0.66rem]" aria-expanded={infoOpen === r.id} onClick={() => setInfoOpen(infoOpen === r.id ? null : r.id)}>
                        Información
                      </button>
                      <span className="salas-count" aria-label={`${r.online} en línea`}>{r.online}</span>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>
      {person && <ProfileSheet key={person.messageId ?? person.username} target={person} signedIn={Boolean(viewer?.signedIn)} onAskCamera={(username) => cameras.act({ action: "request", username })} onBuzz={sendBuzz} onClose={() => setPerson(null)} />}
    </div>
  );
}
