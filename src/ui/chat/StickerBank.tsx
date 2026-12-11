"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type StickerItem = { id: string; url: string; name: string; animated: boolean; mine: boolean; favorite: boolean };
type Bank = { favorites: StickerItem[] };

/** Tus stickers favoritos: los que subes y los que guardas del chat. Tocar uno lo envía. */
export function StickerBank({ onPick, onClose, busy }: { onPick: (id: string) => void; onClose: () => void; busy: boolean }) {
  const [data, setData] = useState<Bank | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [up, setUp] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/chat/stickers", { cache: "no-store" }).catch(() => null);
    if (!r?.ok) return setError("No se pudo cargar el banco de stickers.");
    const d = (await r.json()) as Bank;
    setData(d);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial del banco
    void load();
  }, [load]);

  const call = async (init: RequestInit, url = "/api/chat/stickers") => {
    setError(null);
    const r = await fetch(url, init).catch(() => null);
    if (!r?.ok) {
      const d = (await r?.json().catch(() => ({}))) as { error?: string } | undefined;
      setError(d?.error ?? "No se pudo completar.");
      return false;
    }
    await load();
    return true;
  };

  const upload = async (f: File) => {
    setUp(true);
    const fd = new FormData();
    fd.append("file", f);
    fd.append("name", f.name.replace(/\.[^.]+$/, ""));
    await call({ method: "POST", body: fd });
    setUp(false);
  };
  const toggleFav = (s: StickerItem) => void call({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: s.id, favorite: !s.favorite }) });
  const remove = (s: StickerItem) => window.confirm("¿Borrar este sticker del banco?") && void call({ method: "DELETE" }, `/api/chat/stickers?id=${s.id}`);

  const items = data?.favorites ?? [];

  return (
    <div className="chat-picker chat-stickers" role="group" aria-label="Stickers">
      <div className="chat-sticker-tabs">
        <span className="chat-sticker-title">★ Favoritos</span>
        <button type="button" className="chat-sticker-add" disabled={up} onClick={() => file.current?.click()}>
          {up ? "Subiendo…" : "+ Subir"}
        </button>
        <button type="button" className="chat-sticker-close" onClick={onClose} aria-label="Cerrar stickers">✕</button>
        <input ref={file} type="file" accept="image/png,image/gif,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(f); }} />
      </div>
      {error && <p role="alert" className="chat-menu-error">{error}</p>}
      {data && items.length === 0 ? (
        <p className="mono muted text-[0.62rem]">Aún no tienes stickers. Sube uno, o toca ☆ en un sticker del chat para guardarlo aquí.</p>
      ) : (
        <ul className="chat-sticker-grid">
          {items.map((s) => (
            <li key={s.id}>
              <button type="button" className="chat-sticker-pick" disabled={busy} onClick={() => onPick(s.id)} aria-label={`Enviar sticker ${s.name || ""}`.trim()}>
                {/* eslint-disable-next-line @next/next/no-img-element -- sticker del banco, servido por /api/chat/stickers */}
                <img src={s.url} alt={s.name || "Sticker"} loading="lazy" width={72} height={72} />
              </button>
              <button type="button" className="chat-sticker-fav" aria-pressed={s.favorite} aria-label="Quitar de favoritos" onClick={() => toggleFav(s)}>
                ★
              </button>
              {s.mine && <button type="button" className="chat-sticker-del" aria-label="Borrar mi sticker" onClick={() => remove(s)}>✕</button>}
            </li>
          ))}
        </ul>
      )}
      <p className="mono muted text-[0.58rem]">PNG, GIF o WebP (animados también). Máx. 512 KB y 512×512 px. Lo que envíes al chat lo ve toda la sala.</p>
    </div>
  );
}
