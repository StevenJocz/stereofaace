import { Mp3Encoder } from "@breezystack/lamejs";
import { type Pcm } from "@/modules/aistudio/dsp";

/** Frecuencia de trabajo del navegador: la misma que usa el nodo, para que todo se mezcle sin remuestrear después. */
export const WORK_RATE = 48000;
export const MAX_SOURCE_SECONDS = 600;

/** Decodifica cualquier audio que entienda el navegador (WAV, MP3, OGG, M4A…) a 48 kHz, 1–2 canales. */
export async function decodeToPcm(data: ArrayBuffer): Promise<Pcm> {
  const ctx = new AudioContext({ sampleRate: WORK_RATE });
  try {
    const buf = await ctx.decodeAudioData(data);
    if (buf.duration > MAX_SOURCE_SECONDS) throw new Error(`El audio dura ${Math.round(buf.duration / 60)} min; el máximo para editar aquí es ${MAX_SOURCE_SECONDS / 60} min.`);
    const channels = Array.from({ length: Math.min(2, buf.numberOfChannels) }, (_, i) => buf.getChannelData(i).slice());
    return { sampleRate: buf.sampleRate, channels };
  } catch (e) {
    if (e instanceof DOMException) throw new Error("El navegador no pudo leer ese audio. Prueba con WAV o MP3.");
    throw e;
  } finally {
    void ctx.close();
  }
}

export async function loadPcmFromUrl(url: string): Promise<Pcm> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error("No se pudo descargar el audio.");
  return decodeToPcm(await res.arrayBuffer());
}

/** MP3 a 192 kbps (CBR) con el codificador del navegador; es lo que luego recibe la radio. */
export function encodeMp3(p: Pcm, kbps = 192): Uint8Array {
  const ch = Math.min(2, p.channels.length);
  const enc = new Mp3Encoder(ch, p.sampleRate, kbps);
  const toInt = (f: Float32Array, a: number, b: number): Int16Array => {
    const out = new Int16Array(b - a);
    for (let i = a; i < b; i++) out[i - a] = Math.round(Math.max(-1, Math.min(1, f[i]!)) * 32767);
    return out;
  };
  const n = p.channels[0]!.length;
  const parts: Uint8Array[] = [];
  const BLOCK = 1152 * 20;
  for (let i = 0; i < n; i += BLOCK) {
    const end = Math.min(n, i + BLOCK);
    const chunk = ch === 1 ? enc.encodeBuffer(toInt(p.channels[0]!, i, end)) : enc.encodeBuffer(toInt(p.channels[0]!, i, end), toInt(p.channels[1]!, i, end));
    if (chunk.length) parts.push(new Uint8Array(chunk));
  }
  const tail = enc.flush();
  if (tail.length) parts.push(new Uint8Array(tail));
  const total = parts.reduce((a, b) => a + b.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const part of parts) {
    out.set(part, o);
    o += part.length;
  }
  return out;
}
