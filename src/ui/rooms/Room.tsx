"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { postJson } from "@/ui/chat/chat-client";
import type { Person } from "@/modules/chat/presence";
import type { Room } from "@/modules/chat/rooms";
import { Composer } from "@/ui/chat/Composer";
import { FloatingNotes } from "@/ui/community/FloatingNotes";
import { MessageList } from "@/ui/chat/MessageList";
import { ModBar, ROLE_LABEL } from "@/ui/chat/MessageMenu";
import { useChatStream } from "@/ui/chat/useChatStream";
import { Avatar } from "./Avatar";
import { ProfileSheet, type SheetTarget } from "./ProfileSheet";
import { useLobby } from "./Shell";
import { Stories } from "./Stories";
import { RoomIcon, roomLook } from "./roomLook";
import { STATUS_LABEL, StatusPicker, usePresenceStatus } from "./Status";
import { CameraRequests, FloatingCameras, useCameras, usePublishCamera } from "./Cameras";

export function RoomView({ room }: { room: Room }) {
  const { config, speakersOnly, viewer, me, messages, hasMore, gone, full, notices, camerasTick, buzz, people, online, loadOlder, addLocal } = useChatStream(true, room.slug);
  const cameras = useCameras(room.slug, Boolean(viewer?.signedIn && !viewer.guest), camerasTick);
  usePublishCamera(room.slug, cameras.state.on, cameras.act, cameras.fail);
  const [person, setPerson] = useState<SheetTarget | null>(null);
  const [info, setInfo] = useState(false);
  const [tab, setTab] = useState<"users" | "friends" | "rooms">("users");
  const lobby = useLobby();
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
  // Solo cuentas piden cámara, y no la propia (el servidor lo vuelve a validar).
  const askCamera = viewer?.signedIn && !viewer.guest ? (username: string) => void cameras.act({ action: "request", username }) : undefined;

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
            {viewer?.signedIn && !viewer.guest && <StatusPicker value={presence.status} onChange={presence.setStatus} />}
            {viewer?.signedIn && !viewer.guest && (
              <button type="button" className="btn !px-3 !py-1" aria-pressed={cameras.state.on} title="Transmite tu cámara a quien tú aceptes. Puedes apagarla cuando quieras." onClick={() => void cameras.act({ action: cameras.state.on ? "off" : "on" })}>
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
          <Link href="/salas">Todas</Link>
          {lobby?.rooms.map((r) => (
            <Link key={r.id} href={`/salas/${r.slug}`} aria-current={r.slug === room.slug ? "page" : undefined} style={{ ["--room" as string]: roomLook(r.slug).color }}>
              {r.title}
              {r.online > 0 && <span className="salas-count">{r.online}</span>}
            </Link>
          ))}
        </nav>
        <Stories slug={room.slug} />
        {buzzNote && <p className="salas-buzz-note" role="status">{buzzNote}</p>}
        <CameraRequests cameras={cameras} />
        <FloatingCameras cameras={cameras} room={room.slug} />
        <Ticker rules={room.rules} announcements={messages.filter((m) => m.kind === "announcement" && m.body).slice(-5)} />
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
            <Composer room={room.slug} viewer={viewer} me={me} speakersOnly={speakersOnly} onSent={addLocal} placeholder={`Escribe en ${room.title}…`} />
          </>
        )}
      </div>

      <aside className="salas-side" aria-label="Personas y salas">
        <div role="tablist" aria-label="Panel de la sala" className="salas-tabs">
          {(
            [
              ["users", "Usuarios", online],
              ["friends", "Amigos", lobby?.following.length ?? 0],
              ["rooms", "Salas", lobby?.rooms.length ?? 0],
            ] as const
          ).map(([id, label, n]) => (
            <button key={id} role="tab" type="button" id={`tab-${id}`} aria-selected={tab === id} aria-controls="salas-panel" onClick={() => setTab(id)}>
              {label}
              {n > 0 && <span className="salas-count">{n}</span>}
            </button>
          ))}
        </div>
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

function PeopleList({ people, onPick, onAskCamera }: { people: Person[]; onPick: (t: SheetTarget) => void; onAskCamera?: (username: string) => void }) {
  return (
    <ul className="salas-cards">
      {people.map((p, i) => (
        <li key={p.username ?? `${p.nickname}-${i}`} className="salas-card salas-person" data-rank={p.role ?? undefined}>
          <span className="salas-person-avatar">
            <Avatar nickname={p.nickname} url={p.avatarUrl} role={p.role} />
            <span className="salas-online-dot" data-status={p.status} data-label={STATUS_LABEL[p.status]} tabIndex={0} role="img" aria-label={STATUS_LABEL[p.status]} />
          </span>
          <span className="salas-person-main">
            <span className={p.role ? `salas-name role-${p.role}` : "salas-name"}>{p.nickname}</span>
            {p.role && <span className={`chat-role role-${p.role}`}>{ROLE_LABEL[p.role]}</span>}
          </span>
          {p.camera &&
            (onAskCamera && p.username ? (
              <button type="button" className="salas-cam-live" aria-label={`Pedir ver la cámara de ${p.nickname}`} title="Pedir ver su cámara" onClick={() => onAskCamera(p.username!)}>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="2" y="6" width="13" height="12" rx="2" />
                <path d="m15 10 6-3v10l-6-3z" />
              </svg>
              </button>
            ) : (
              <span className="salas-cam-live" role="img" aria-label="Tiene la cámara encendida">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="2" y="6" width="13" height="12" rx="2" />
                <path d="m15 10 6-3v10l-6-3z" />
              </svg>
              </span>
            ))}
          {p.username && (
            <button type="button" className="salas-dots" aria-label={`Opciones de ${p.nickname}`} aria-haspopup="dialog" onClick={() => onPick({ username: p.username!, nickname: p.nickname, role: p.role, camera: p.camera })}>
              <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.9" /><circle cx="12" cy="12" r="1.9" /><circle cx="19" cy="12" r="1.9" /></svg>
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Cinta que se desplaza con las reglas fijadas y los últimos anuncios reales de la sala. */
function Ticker({ rules, announcements }: { rules: string | null; announcements: { id: number; nickname: string; body: string | null }[] }) {
  const items = [
    ...(rules ? [{ key: "reglas", label: "Fijado", text: rules.replace(/\s+/g, " ") }] : []),
    ...announcements.map((a) => ({ key: String(a.id), label: `Anuncio · ${a.nickname}`, text: a.body ?? "" })),
  ];
  if (items.length === 0) return null;
  const chars = items.reduce((n, i) => n + i.label.length + i.text.length, 0);
  const track = (hidden: boolean) => (
    <ul aria-hidden={hidden || undefined}>
      {items.map((i) => (
        <li key={i.key}>
          <span className="mono text-accent-ink">{i.label}</span> {i.text}
        </li>
      ))}
    </ul>
  );
  return (
    <div className="salas-ticker" role="region" aria-label="Reglas y anuncios de la sala" tabIndex={0}>
      <div className="salas-ticker-track" style={{ ["--ticker-s" as string]: `${Math.max(20, Math.round(chars * 0.22))}s` }}>
        {track(false)}
        {track(true)}
      </div>
    </div>
  );
}
