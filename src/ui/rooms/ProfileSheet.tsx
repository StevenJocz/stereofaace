"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { ProfileCard } from "@/modules/chat/cards";
import type { ChatRole } from "@/modules/chat/roles";
import { postJson } from "@/ui/chat/chat-client";
import { ROLE_LABEL } from "@/ui/chat/MessageMenu";
import { Check } from "@/ui/chat/parts";
import { Sheet } from "./Sheet";
import { Avatar } from "./Avatar";

/** A quién se tocó: por un mensaje suyo o por su @usuario. El navegador no conoce ids de cuenta. */
export type SheetTarget = { messageId?: number; username?: string; nickname: string; role: Exclude<ChatRole, "member"> | null; mine?: boolean; guest?: boolean; /** Tiene la cámara encendida: solo entonces se ofrece pedirla. */ camera?: boolean };

/** Dónde se tocó por última vez: el menú se abre junto a ese punto. */
let last = { x: 0, y: 0 };
if (typeof window !== "undefined") window.addEventListener("pointerdown", (e) => (last = { x: e.clientX, y: e.clientY }), true);
const MENU_W = 288;
const MENU_H = 320;

const REASONS = { spam: "Spam", ofensivo: "Ofensivo", suplantacion: "Suplantación", derechos: "Derechos de autor", otro: "Otro" } as const;

export function ProfileSheet({ target, signedIn, onAskCamera, onBuzz, onClose }: { target: SheetTarget; signedIn: boolean; onAskCamera?: (username: string) => Promise<boolean>; onBuzz?: (username: string) => Promise<string | null>; onClose: () => void }) {
  const [card, setCard] = useState<ProfileCard | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState<keyof typeof REASONS>("spam");
  const [detail, setDetail] = useState("");
  const [pos] = useState(() => {
    const w = typeof window === "undefined" ? 1200 : window.innerWidth;
    const h = typeof window === "undefined" ? 800 : window.innerHeight;
    const left = Math.max(8, Math.min(last.x - 24, w - MENU_W - 8));
    const below = last.y + 14 + MENU_H < h;
    return { left, top: below ? last.y + 14 : Math.max(8, last.y - MENU_H - 14) };
  });
  const by = target.messageId ? { message: target.messageId } : { username: target.username };

  useEffect(() => {
    if (target.guest) return; // un invitado no tiene ficha
    const query = target.messageId ? `message=${target.messageId}` : `username=${encodeURIComponent(target.username ?? "")}`;
    let alive = true;
    fetch(`/api/rooms/profile?${query}`, { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ card: ProfileCard }>) : null))
      .then((d) => alive && setCard(d?.card ?? null))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [target.messageId, target.username, target.guest]);

  const follow = async () => {
    if (!card?.username) return;
    setNote(null);
    const r = card.following
      ? await fetch(`/api/spaces/follow?username=${encodeURIComponent(card.username)}`, { method: "DELETE" }).catch(() => null)
      : await fetch("/api/spaces/follow", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: card.username }) }).catch(() => null);
    if (r?.ok) setCard({ ...card, following: !card.following });
    else setNote({ ok: false, text: "No se pudo completar." });
  };

  const askCamera = async () => {
    if (!card?.username || !onAskCamera) return;
    if (await onAskCamera(card.username)) setNote({ ok: true, text: `Solicitud enviada a ${target.nickname}.` });
    else setNote({ ok: false, text: "No se pudo pedir la cámara. Revisa el aviso en la sala." });
  };

  const buzz = async () => {
    if (!card?.username || !onBuzz) return;
    const error = await onBuzz(card.username);
    setNote(error ? { ok: false, text: error } : { ok: true, text: `Zumbido enviado a ${target.nickname}.` });
  };

  const block = async () => {
    if (!window.confirm(`¿Bloquear a ${target.nickname}? Dejarás de ver lo que escribe.`)) return;
    const r = await postJson("/api/rooms/blocks", by);
    if (r.ok) onClose();
    else setNote({ ok: false, text: r.error });
  };

  const report = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await postJson("/api/rooms/reports", { messageId: target.messageId, reason, detail: detail.trim() || undefined });
    if (!r.ok) return setNote({ ok: false, text: r.error });
    setReporting(false);
    setNote({ ok: true, text: "Reporte enviado. Lo revisará el equipo de la sala." });
  };

  const canAct = signedIn && !target.mine;
  return (
    <Sheet label={`Menú de ${target.nickname}`} onClose={onClose} style={pos}>
      <div className="salas-menu-head">
        <Avatar nickname={target.nickname} url={card?.avatarUrl ?? null} role={target.role} />
        <div className="min-w-0">
          <p className={target.role ? `salas-name role-${target.role}` : "salas-name"}>
            {card?.nickname ?? target.nickname}
            {card?.verified && <Check />}
          </p>
          <p className="salas-menu-sub mono">
            {target.role ? ROLE_LABEL[target.role] : target.guest ? "Invitado" : card?.username ? `@${card.username}` : "Miembro"}
          </p>
        </div>
      </div>
      {card && card.genres.length > 0 && <p className="salas-menu-genres mono">{card.genres.join(" · ")}</p>}
      <ul className="salas-menu-list">
        {card?.username && canAct && (
          <li>
            <button type="button" onClick={() => void follow()}>
              <span aria-hidden="true">{card.following ? "✓" : "+"}</span>
              {card.following ? "Dejar de seguir" : "Agregar amigo/a"}
            </button>
          </li>
        )}
        {card?.username && canAct && onAskCamera && target.camera && (
          <li>
            <button type="button" onClick={() => void askCamera()}>
              <span aria-hidden="true">▶</span>Solicitar cámara
            </button>
          </li>
        )}
        {card?.username && canAct && onBuzz && (
          <li>
            <button type="button" onClick={() => void buzz()}>
              <span aria-hidden="true">≋</span>Enviar zumbido
            </button>
          </li>
        )}
        {card?.username && (
          <li>
            <Link href={`/@${card.username}`}>
              <span aria-hidden="true">👤</span>Perfil
            </Link>
          </li>
        )}
        {canAct && target.messageId && (
          <li>
            <button type="button" aria-expanded={reporting} onClick={() => setReporting(!reporting)}>
              <span aria-hidden="true">⚑</span>Reportar al moderador
            </button>
          </li>
        )}
        {canAct && !target.guest && (
          <li>
            <button type="button" className="salas-menu-danger" onClick={() => void block()}>
              <span aria-hidden="true">⊘</span>Bloquear
            </button>
          </li>
        )}
      </ul>
      {!card?.username && !canAct && <p className="salas-menu-sub mono">{signedIn ? "Eres tú." : "Entra a tu cuenta para seguir, reportar o bloquear."}</p>}
      {reporting && (
        <form onSubmit={(e) => void report(e)} className="salas-menu-report">
          <select className="input w-full" aria-label="Motivo" value={reason} onChange={(e) => setReason(e.target.value as keyof typeof REASONS)}>
            {Object.entries(REASONS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
          <input className="input w-full" aria-label="Detalle (opcional)" placeholder="Detalle (opcional)" maxLength={300} value={detail} onChange={(e) => setDetail(e.target.value)} />
          <button type="submit" className="btn btn-accent w-fit !px-3 !py-1">Enviar reporte</button>
        </form>
      )}
      {note && (
        <p role={note.ok ? "status" : "alert"} className={note.ok ? "mono text-accent-ink mt-2" : "salas-error mt-2"}>
          {note.text}
        </p>
      )}
    </Sheet>
  );
}
