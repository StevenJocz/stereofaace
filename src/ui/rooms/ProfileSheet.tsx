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
export type SheetTarget = { messageId?: number; username?: string; nickname: string; role: Exclude<ChatRole, "member"> | null; mine?: boolean };

const REASONS = { spam: "Spam", ofensivo: "Ofensivo", suplantacion: "Suplantación", derechos: "Derechos de autor", otro: "Otro" } as const;

export function ProfileSheet({ target, signedIn, onClose }: { target: SheetTarget; signedIn: boolean; onClose: () => void }) {
  const [card, setCard] = useState<ProfileCard | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState<keyof typeof REASONS>("spam");
  const [detail, setDetail] = useState("");
  const by = target.messageId ? { message: target.messageId } : { username: target.username };

  useEffect(() => {
    const query = target.messageId ? `message=${target.messageId}` : `username=${encodeURIComponent(target.username ?? "")}`;
    let alive = true;
    fetch(`/api/rooms/profile?${query}`, { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ card: ProfileCard }>) : null))
      .then((d) => alive && setCard(d?.card ?? null))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [target.messageId, target.username]);

  const follow = async () => {
    if (!card?.username) return;
    setNote(null);
    const r = card.following
      ? await fetch(`/api/spaces/follow?username=${encodeURIComponent(card.username)}`, { method: "DELETE" }).catch(() => null)
      : await fetch("/api/spaces/follow", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: card.username }) }).catch(() => null);
    if (r?.ok) setCard({ ...card, following: !card.following });
    else setNote({ ok: false, text: "No se pudo completar." });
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

  return (
    <Sheet label={`Ficha de ${target.nickname}`} onClose={onClose}>
      <div className="flex items-center gap-3">
        <Avatar nickname={target.nickname} url={card?.avatarUrl ?? null} role={target.role} />
        <div className="min-w-0">
          <p className={target.role ? `salas-name role-${target.role}` : "salas-name"}>
            {card?.nickname ?? target.nickname}
            {card?.verified && <Check />}
          </p>
          {target.role && <span className={`chat-role role-${target.role}`}>{ROLE_LABEL[target.role]}</span>}
        </div>
      </div>
      {card && card.genres.length > 0 && <p className="mono muted mt-3">{card.genres.join(" · ")}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        {card?.username && signedIn && !target.mine && (
          <button type="button" className="btn btn-accent !px-3 !py-1" aria-pressed={card.following} onClick={() => void follow()}>
            {card.following ? "Siguiendo" : "Seguir"}
          </button>
        )}
        {card?.username && (
          <Link href={`/@${card.username}`} className="btn !px-3 !py-1">
            Ver su Space
          </Link>
        )}
        {signedIn && !target.mine && target.messageId && (
          <button type="button" className="btn !px-3 !py-1" aria-expanded={reporting} onClick={() => setReporting(!reporting)}>
            Reportar mensaje
          </button>
        )}
        {signedIn && !target.mine && (
          <button type="button" className="btn !px-3 !py-1" onClick={() => void block()}>
            Bloquear
          </button>
        )}
      </div>
      {reporting && (
        <form onSubmit={(e) => void report(e)} className="mt-3 grid gap-2">
          <label className="block">
            <span className="mono muted block">Motivo</span>
            <select className="input w-full" value={reason} onChange={(e) => setReason(e.target.value as keyof typeof REASONS)}>
              {Object.entries(REASONS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mono muted block">Detalle (opcional)</span>
            <input className="input w-full" maxLength={300} value={detail} onChange={(e) => setDetail(e.target.value)} />
          </label>
          <button type="submit" className="btn w-fit !px-3 !py-1">Enviar reporte</button>
        </form>
      )}
      {note && (
        <p role={note.ok ? "status" : "alert"} className={note.ok ? "mono text-accent-ink mt-3" : "salas-error mt-3"}>
          {note.text}
        </p>
      )}
    </Sheet>
  );
}
