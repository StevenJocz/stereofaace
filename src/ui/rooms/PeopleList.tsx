"use client";

import type { Person } from "@/modules/chat/presence";
import { ROLE_LABEL } from "@/ui/chat/MessageMenu";
import { Avatar } from "./Avatar";
import type { SheetTarget } from "./ProfileSheet";
import { STATUS_LABEL } from "./Status";

export function PeopleList({ people, onPick, onAskCamera }: { people: Person[]; onPick: (t: SheetTarget) => void; onAskCamera?: (username: string) => void }) {
  return (
    <ul className="salas-cards">
      {people.map((p, i) => (
        <li key={p.username ?? `${p.guest ? "guest-" : ""}${p.nickname}-${i}`} className="salas-card salas-person" data-rank={p.role ?? undefined}>
          <span className="salas-person-avatar">
            <Avatar nickname={p.nickname} url={p.avatarUrl} role={p.role} />
            <span className="salas-online-dot" data-status={p.status} data-label={STATUS_LABEL[p.status]} tabIndex={0} role="img" aria-label={STATUS_LABEL[p.status]} />
          </span>
          <span className="salas-person-main">
            <span className={p.role ? `salas-name role-${p.role}` : "salas-name"}>{p.nickname}</span>
            {p.role && <span className={`chat-role role-${p.role}`}>{ROLE_LABEL[p.role]}</span>}
            {p.guest && <span className="chat-role">Invitado</span>}
          </span>
          {p.camera &&
            (onAskCamera && p.username && !p.self ? (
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
            <button type="button" className="salas-dots" aria-label={`Opciones de ${p.nickname}`} aria-haspopup="dialog" onClick={() => onPick({ username: p.username!, nickname: p.nickname, role: p.role, camera: p.camera && !p.self })}>
              <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.9" /><circle cx="12" cy="12" r="1.9" /><circle cx="19" cy="12" r="1.9" /></svg>
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
