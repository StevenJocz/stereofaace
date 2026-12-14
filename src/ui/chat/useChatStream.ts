"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Person } from "@/modules/chat/presence";
import type { PublicMessage } from "@/modules/chat/service";
import { applyHello, mergeMessages, type ChatConfig, type Me, type MessagesResponse, type Viewer } from "./chat-client";
import { withParticipants, withReplay, type Replay } from "./replay";
import { useReplay } from "./useReplay";

type Hello = { messages: PublicMessage[]; hasMore: boolean; reset: boolean; removed: number[]; config: ChatConfig; speakersOnly: boolean; viewer: Viewer; me: Me | null; people: Person[]; online: number; replay: Replay | null };

/** Aviso de la sala que no se guarda (bienvenida): queda tras el último mensaje visto al llegar. */
export type Notice = { key: number; name: string; afterId: number };

const RETRY_MS = 15_000;

/** Conexión en vivo con la sala; solo existe mientras el panel está abierto. */
export function useChatStream(open: boolean, room = "general") {
  const [config, setConfig] = useState<ChatConfig | null>(null);
  const [speakersOnly, setSpeakersOnly] = useState(false);
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [messages, setMessages] = useState<PublicMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [gone, setGone] = useState(false);
  const [full, setFull] = useState(false);
  const [presence, setPresence] = useState<{ people: Person[]; online: number }>({ people: [], online: 0 });
  const [notices, setNotices] = useState<Notice[]>([]);
  const [camerasTick, setCamerasTick] = useState(0);
  const [buzz, setBuzz] = useState<{ key: number; name: string } | null>(null);
  const buzzSeq = useRef(0);
  const lastRef = useRef<number | undefined>(undefined);
  const [replay, setReplay] = useState<Replay | null>(null);
  const replayTimes = useReplay(room, replay);
  const noticeSeq = useRef(0);

  useEffect(() => {
    if (!open) return;
    let source: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let alive = true;
    const seen = (id: number) => {
      lastRef.current = Math.max(lastRef.current ?? 0, id);
    };
    const connect = () => {
      if (!alive) return;
      const after = lastRef.current;
      source = new EventSource(`/api/chat/stream?room=${encodeURIComponent(room)}${after === undefined ? "" : `&after=${after}`}`);
      const on = <T,>(name: string, fn: (data: T) => void) => source!.addEventListener(name, (e) => fn(JSON.parse((e as MessageEvent<string>).data) as T));
      on<Hello>("hello", (d) => {
        const first = lastRef.current === undefined || d.reset;
        d.messages.forEach((m) => seen(m.id));
        setConfig(d.config);
        setSpeakersOnly(d.speakersOnly);
        setViewer(d.viewer);
        setMe(d.me);
        // Misma conversación tras reconectar: se conserva para no reiniciar el reloj.
        setReplay((cur) => (cur && d.replay && cur.version === d.replay.version ? cur : d.replay));
        setPresence({ people: d.people, online: d.online });
        if (first) setHasMore(d.hasMore);
        setMessages((cur) => applyHello(d.reset ? [] : cur, d.messages, d.removed));
      });
      // Sala con 100 personas: no se reintenta en bucle; se avisa y se puede volver a probar.
      on("full", () => {
        alive = false;
        source?.close();
        setFull(true);
      });
      on("cameras", () => setCamerasTick((n) => n + 1));
      on<{ name: string }>("buzz", ({ name }) => setBuzz({ key: ++buzzSeq.current, name }));
      on<{ people: Person[]; online: number }>("presence", setPresence);
      on<{ name: string }>("welcome", ({ name }) => setNotices((cur) => [...cur, { key: ++noticeSeq.current, name, afterId: lastRef.current ?? 0 }].slice(-30)));
      on<PublicMessage>("message", (m) => {
        seen(m.id);
        setMessages((cur) => mergeMessages(cur, [m]));
      });
      on<{ id: number }>("delete", ({ id }) => setMessages((cur) => cur.filter((m) => m.id !== id)));
      on<{ config: ChatConfig; speakersOnly: boolean }>("state", (d) => {
        setConfig(d.config);
        setSpeakersOnly(d.speakersOnly);
      });
      on<{ viewer: Viewer; me: Me | null }>("me", (d) => {
        setViewer(d.viewer);
        setMe(d.me);
      });
      // La sala se archivó o dejó de ser pública: no hay que volver a conectar.
      on("gone", () => {
        alive = false;
        source?.close();
        setGone(true);
      });
      // El navegador reintenta solo los cortes de red; si el servidor rechaza la conexión, hay que volver a abrirla.
      source.onerror = () => {
        if (source?.readyState === EventSource.CLOSED) retry = setTimeout(connect, RETRY_MS);
      };
    };
    connect();
    return () => {
      alive = false;
      clearTimeout(retry);
      source?.close();
    };
  }, [open, room]);

  const loadOlder = useCallback(async () => {
    const first = messages[0]?.id;
    if (first === undefined) return;
    const r = await fetch(`/api/chat/messages?room=${encodeURIComponent(room)}&before=${first}`, { cache: "no-store" }).catch(() => null);
    if (!r?.ok) return;
    const d = (await r.json()) as MessagesResponse;
    setHasMore(d.hasMore);
    setMessages((cur) => mergeMessages(cur, d.messages, Number.MAX_SAFE_INTEGER));
  }, [messages, room]);

  const addLocal = useCallback((m: PublicMessage) => setMessages((cur) => mergeMessages(cur, [m])), []);

  return { config, speakersOnly, viewer, me, messages: replay ? withReplay(messages, replay.turns, replayTimes) : messages, hasMore, gone, full, notices, camerasTick, buzz, ...(replay ? { people: withParticipants(presence.people, replay.turns), online: presence.online + withParticipants(presence.people, replay.turns).length - presence.people.length } : presence), loadOlder, addLocal };
}
