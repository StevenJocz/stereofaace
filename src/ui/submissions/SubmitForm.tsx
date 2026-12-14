"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { LINK_KEYS, PHOTO_MAX_BYTES, SONG_MAX_BYTES } from "@/modules/submissions/validators";
import { Field } from "@/ui/admin/fields";
import { Disc } from "./Disc";
import { Drop } from "./Drop";
import { Sent } from "./Sent";
import "./submit.css";

const LINK_LABEL: Record<(typeof LINK_KEYS)[number], string> = {
  spotify: "Spotify",
  soundcloud: "SoundCloud",
  bandcamp: "Bandcamp",
  youtube: "YouTube",
  instagram: "Instagram",
  x: "X (Twitter)",
  facebook: "Facebook",
  tiktok: "TikTok",
  web: "Sitio web",
};

type State = { status: "idle" | "sending" | "sent"; error?: string; fields?: Record<string, string[]> };
const REVIEW = "Revisa los campos marcados.";

/** URL temporal para previsualizar el archivo elegido. */
function usePreview(file: File | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file) return;
    const next = URL.createObjectURL(file);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- la URL vive y muere con el efecto
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return file ? url : null;
}

function Block({ step, title, note, tone, children }: { step: string; title: string; note: string; tone: string; children: ReactNode }) {
  return (
    <section className="sub-block" style={{ ["--tone" as string]: tone }}>
      <header>
        <span className="sub-num">
          <span>{step}</span>
        </span>
        <div>
          <h2 className="display-up">{title}</h2>
          <p>{note}</p>
        </div>
      </header>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </section>
  );
}

/** Formulario público para enviar una canción. La validación definitiva es la del servidor. */
export function SubmitForm() {
  const [state, setState] = useState<State>({ status: "idle" });
  const [song, setSong] = useState<File | null>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const [card, setCard] = useState({ artistName: "", songTitle: "" });
  const [about, setAbout] = useState(0);
  const form = useRef<HTMLFormElement>(null);
  const songUrl = usePreview(song);
  const photoUrl = usePreview(photo);
  const e = (k: string) => state.fields?.[k];

  // Lleva la vista al primer campo que falló.
  useEffect(() => {
    if (state.fields) form.current?.querySelector("[aria-invalid='true']")?.closest("div")?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [state.fields]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if ((song?.size ?? 0) > SONG_MAX_BYTES) return setState({ status: "idle", error: REVIEW, fields: { song: ["La canción supera el máximo de 20 MB"] } });
    if ((photo?.size ?? 0) > PHOTO_MAX_BYTES) return setState({ status: "idle", error: REVIEW, fields: { photo: ["La foto supera el máximo de 5 MB"] } });
    setState({ status: "sending" });
    try {
      const res = await fetch("/api/submissions", { method: "POST", body: data });
      if (res.ok) return setState({ status: "sent" });
      const body = (await res.json().catch(() => null)) as { error?: string; fields?: Record<string, string[]> } | null;
      setState({ status: "idle", error: body?.error ?? "No pudimos recibir tu canción. Inténtalo de nuevo.", fields: body?.fields });
    } catch {
      setState({ status: "idle", error: "Se cortó la conexión. Inténtalo de nuevo." });
    }
  }

  if (state.status === "sent")
    return (
      <Sent
        artist={card.artistName}
        song={card.songTitle}
        photo={photoUrl}
        onAgain={() => {
          setSong(null);
          setPhoto(null);
          setCard({ artistName: "", songTitle: "" });
          setAbout(0);
          setState({ status: "idle" });
        }}
      />
    );

  const sending = state.status === "sending";
  return (
    <form
      ref={form}
      onSubmit={send}
      onInput={(event) => {
        const { name, value } = event.target as HTMLInputElement;
        if (name === "artistName" || name === "songTitle") setCard((c) => ({ ...c, [name]: value }));
        if (name === "songDescription") setAbout(value.length);
      }}
      className="sub-layout"
      noValidate
    >
      <div className="grid gap-6">
        <Block step="1" title="Tu banda" note="Cuéntanos quiénes son los que están haciendo ruido." tone="#c6ff00">
          <Field label="Banda o artista *" name="artistName" errors={e("artistName")}>
            <input id="artistName" name="artistName" className="input" maxLength={120} placeholder="Como quieres que suene al aire" aria-invalid={!!e("artistName")} />
          </Field>
          <Field label="¿Quiénes son?" name="members" errors={e("members")}>
            <input id="members" name="members" className="input" maxLength={200} placeholder="Integrantes o tu nombre" />
          </Field>
          <Field label="Su historia *" name="bio" errors={e("bio")} className="sm:col-span-2">
            <textarea id="bio" name="bio" className="input" rows={5} maxLength={4000} placeholder="De dónde vienen, qué suenan, por qué empezaron…" aria-invalid={!!e("bio")} />
          </Field>
          <div className="sm:col-span-2">
            <Drop name="photo" title="Suelta aquí la foto de la banda" hint="JPG, PNG, WebP o AVIF · máximo 5 MB" accept="image/jpeg,image/png,image/webp,image/avif" file={photo} errors={e("photo")} onPick={setPhoto} />
          </div>
        </Block>

        <Block step="2" title="Tu canción" note="Una por envío. Mándanos la que más los representa." tone="#ff4fd8">
          <Field label="Título *" name="songTitle" errors={e("songTitle")} className="sm:col-span-2">
            <input id="songTitle" name="songTitle" className="input" maxLength={120} aria-invalid={!!e("songTitle")} />
          </Field>
          <Field label="¿De qué va? *" name="songDescription" errors={e("songDescription")} hint={`${about}/300`} className="sm:col-span-2">
            <textarea id="songDescription" name="songDescription" className="input" maxLength={300} aria-invalid={!!e("songDescription")} />
          </Field>
          <div className="sm:col-span-2">
            <Drop name="song" title="Suelta aquí tu MP3" hint="Máximo 20 MB" accept="audio/mpeg,.mp3" file={song} errors={e("song")} onPick={setSong}>
              {songUrl && <audio controls preload="metadata" src={songUrl} className="mt-3 w-full" />}
            </Drop>
          </div>
        </Block>

        <Block step="3" title="Dónde los siguen" note="Opcional. Enlaces completos, con https://" tone="#38e1ff">
          {LINK_KEYS.map((k) => (
            <Field key={k} label={LINK_LABEL[k]} name={`link_${k}`} errors={e(`links.${k}`)}>
              <input id={`link_${k}`} name={`link_${k}`} type="url" className="input" placeholder="https://" aria-invalid={!!e(`links.${k}`)} />
            </Field>
          ))}
        </Block>

        <Block step="4" title="¡A sonar!" note="Último paso." tone="#9b6bff">
          <Field label="Correo de contacto *" name="email" errors={e("email")} hint="Solo para responderte. No se publica." className="sm:col-span-2">
            <input id="email" name="email" type="email" className="input" maxLength={200} autoComplete="email" aria-invalid={!!e("email")} />
          </Field>
          {/* Campo trampa para robots: fuera de la vista y del teclado. */}
          <div aria-hidden="true" className="absolute left-[-9999px]">
            <input name="website" tabIndex={-1} autoComplete="off" />
          </div>
          <div className="sm:col-span-2">
            <label className="flex items-start gap-3 text-[0.95rem]">
              <input type="checkbox" name="rights" className="mt-1" aria-invalid={!!e("rights")} />
              <span>
                Tengo los derechos de la canción y la foto, y autorizo a StereoFace a emitir la canción y a publicar la foto, la biografía y los enlaces. He leído la{" "}
                <Link href="/pagina/privacidad" className="text-accent-ink underline">
                  política de privacidad
                </Link>
                .
              </span>
            </label>
            {e("rights")?.map((m) => (
              <p key={m} role="alert" className="mono mt-1 text-[#ff8a8a]">
                {m}
              </p>
            ))}
          </div>
          <div className="grid gap-3 sm:col-span-2">
            <button type="submit" className="sub-go" disabled={sending}>
              <span>{sending ? "Subiendo tu canción…" : "Mandar a la cabina"}</span>
              <span className={sending ? "sub-eq is-on" : "sub-eq"} aria-hidden="true">
                <i />
                <i />
                <i />
                <i />
                <i />
              </span>
            </button>
            {state.error && (
              <p role="alert" className="mono text-[#ff8a8a]">
                {state.error}
              </p>
            )}
          </div>
        </Block>
      </div>

      <aside className="sub-card" aria-label="Vista previa de tu ficha">
        <p className="mono muted">Así van a sonar</p>
        <Disc photo={photoUrl} spinning={!!song} />
        <p className="display-up sub-card-name">{card.artistName || "Tu banda"}</p>
        <p className="mono text-accent-ink">{card.songTitle ? `«${card.songTitle}»` : "Tu canción"}</p>
      </aside>
    </form>
  );
}
