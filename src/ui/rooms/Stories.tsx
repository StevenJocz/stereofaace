"use client";

import { useCallback, useEffect, useState } from "react";
import type { Story } from "@/modules/chat/stories";
import { ROLE_LABEL } from "@/ui/chat/MessageMenu";
import { Avatar } from "./Avatar";
import { Sheet } from "./Sheet";

const REFRESH_MS = 30_000;
const ADVANCE_MS = 6000;
const SEEN_KEY = "sf-stories-seen";

const readSeen = (): string[] => {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
};

/** Las fotos se reducen en el navegador: caben en el límite y se van los datos de la cámara (lugar, equipo). */
async function shrink(file: File): Promise<File> {
  if (file.type === "image/gif") return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.82));
    return blob ? new File([blob], "historia.jpg", { type: "image/jpeg" }) : file;
  } catch {
    return file;
  }
}

/** Fila de historias de la sala. El navegador recuerda cuáles se vieron; el servidor no. */
export function Stories({ slug }: { slug: string }) {
  const [stories, setStories] = useState<Story[]>([]);
  const [canPost, setCanPost] = useState(false);
  const [seen, setSeen] = useState<string[]>([]);
  const [viewing, setViewing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/rooms/stories?room=${encodeURIComponent(slug)}`, { cache: "no-store" });
      if (!r.ok) return;
      const d = (await r.json()) as { stories: Story[]; canPost: boolean };
      setStories(d.stories);
      setCanPost(d.canPost);
    } catch {
      /* sin red: se reintenta en el siguiente ciclo */
    }
  }, [slug]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial desde el servidor y el navegador
    setSeen(readSeen());
    void load();
    const t = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  const markSeen = useCallback((id: string) => {
    setSeen((cur) => {
      if (cur.includes(id)) return cur;
      const next = [...cur, id].slice(-200);
      try {
        localStorage.setItem(SEEN_KEY, JSON.stringify(next));
      } catch {
        /* sin almacenamiento: se recuerda solo en esta visita */
      }
      return next;
    });
  }, []);

  const groups = [...new Set(stories.map((s) => s.group))].map((g) => stories.filter((s) => s.group === g));
  if (groups.length === 0 && !canPost) return null;
  // Dentro del visor se recorren juntas las de cada persona.
  const ordered = groups.flat();

  return (
    <div className="salas-stories">
      <ul>
        {canPost && (
          <li>
            <button type="button" onClick={() => setAdding(true)}>
              <span className="salas-story-add" aria-hidden="true">+</span>
              <span className="mono">Tu historia</span>
            </button>
          </li>
        )}
        {groups.map((list) => {
          const first = list.find((s) => !seen.includes(s.id));
          const { nickname, role } = list[0];
          return (
            <li key={list[0].group}>
              <button type="button" onClick={() => setViewing((first ?? list[0]).id)} aria-label={`Historias de ${nickname}, ${ROLE_LABEL[role]}${first ? ", sin ver" : ""}`}>
                <span className={`salas-story role-${role}`} data-new={Boolean(first)}>
                  <Avatar nickname={nickname} url={null} role={role} />
                </span>
                <span className="mono truncate">{nickname}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {viewing && (
        <Viewer
          stories={ordered}
          id={viewing}
          onShow={setViewing}
          onSeen={markSeen}
          onClose={() => setViewing(null)}
          onDeleted={() => {
            setViewing(null);
            void load();
          }}
        />
      )}
      {adding && (
        <AddStory
          slug={slug}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            void load();
          }}
        />
      )}
    </div>
  );
}

function Viewer({ stories, id, onShow, onSeen, onClose, onDeleted }: { stories: Story[]; id: string; onShow: (id: string) => void; onSeen: (id: string) => void; onClose: () => void; onDeleted: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const index = stories.findIndex((s) => s.id === id);
  const story = stories[index];
  const step = useCallback(
    (by: 1 | -1) => {
      const next = stories[index + by];
      if (next) onShow(next.id);
      else if (by === 1) onClose();
    },
    [stories, index, onShow, onClose],
  );

  useEffect(() => {
    if (story) onSeen(story.id);
    else onClose(); // la borraron o venció mientras se veía
  }, [story, onSeen, onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") step(1);
      if (e.key === "ArrowLeft") step(-1);
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, onClose]);

  // Avanza sola, salvo que la persona pida menos movimiento.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setTimeout(() => step(1), ADVANCE_MS);
    return () => clearTimeout(t);
  }, [id, step]);

  if (!story) return null;
  const remove = async () => {
    if (!window.confirm("¿Borrar esta historia?")) return;
    const r = await fetch(`/api/rooms/stories?id=${story.id}`, { method: "DELETE" }).catch(() => null);
    if (r?.ok) onDeleted();
    else setError("No se pudo borrar.");
  };

  return (
    <div className="salas-viewer" role="dialog" aria-modal="true" aria-label={`Historia de ${story.nickname}`}>
      <header>
        <p>
          <span className={`salas-name role-${story.role}`}>{story.nickname}</span>
          <span className="mono muted">
            {ROLE_LABEL[story.role]} · {new Date(story.at).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" })} · {index + 1}/{stories.length}
          </span>
        </p>
        <span className="flex gap-2">
          {story.canDelete && (
            <button type="button" className="btn !px-3 !py-1" onClick={() => void remove()}>
              Borrar
            </button>
          )}
          <button type="button" className="btn !px-3 !py-1" onClick={onClose} autoFocus>
            Cerrar
          </button>
        </span>
      </header>
      <figure>
        {story.imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- imagen de la historia, con permiso comprobado por el servidor
          <img src={story.imageUrl} alt={story.text ?? `Imagen de ${story.nickname}`} />
        )}
        {story.text && <figcaption data-solo={!story.imageUrl}>{story.text}</figcaption>}
      </figure>
      {error && <p role="alert" className="salas-error">{error}</p>}
      <footer>
        <button type="button" className="btn !px-3 !py-1" onClick={() => step(-1)} disabled={index === 0}>
          ← Anterior
        </button>
        <button type="button" className="btn !px-3 !py-1" onClick={() => step(1)}>
          Siguiente →
        </button>
      </footer>
    </div>
  );
}

function AddStory({ slug, onClose, onSaved }: { slug: string; onClose: () => void; onSaved: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body = new FormData();
    body.set("room", slug);
    body.set("text", text);
    if (file) body.set("file", await shrink(file));
    const r = await fetch("/api/rooms/stories", { method: "POST", body }).catch(() => null);
    setBusy(false);
    if (r?.ok) return onSaved();
    const d = r ? ((await r.json().catch(() => ({}))) as { error?: string }) : {};
    setError(d.error ?? "No se pudo publicar.");
  };

  return (
    <Sheet label="Nueva historia" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)} className="grid gap-3">
        <p className="mono muted">Nueva historia · dura 24 horas</p>
        <label className="block">
          <span className="mono muted block">Imagen o GIF (opcional)</span>
          <input type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/gif" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        <label className="block">
          <span className="mono muted flex justify-between">
            <span>Texto</span>
            <span>{text.length}/200</span>
          </span>
          <textarea className="input w-full" rows={3} maxLength={200} value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        {error && <p role="alert" className="salas-error">{error}</p>}
        <button type="submit" className="btn btn-accent w-fit !px-3 !py-1" disabled={busy || (!file && !text.trim())}>
          {busy ? "Publicando…" : "Publicar"}
        </button>
      </form>
    </Sheet>
  );
}
