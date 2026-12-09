/** Lectura mínima y estricta de la cabecera WAV (PCM / float) para validar lo que sube el nodo sin depender de FFmpeg. */
export type WavInfo = { sampleRate: number; channels: number; bitDepth: number; durationSec: number; format: "pcm" | "float" };

const tag = (b: Uint8Array, at: number) => String.fromCharCode(b[at]!, b[at + 1]!, b[at + 2]!, b[at + 3]!);

export function parseWav(bytes: Uint8Array): WavInfo | null {
  if (bytes.length < 44 || tag(bytes, 0) !== "RIFF" || tag(bytes, 8) !== "WAVE") return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 12;
  let fmt: { code: number; channels: number; rate: number; bits: number; blockAlign: number } | null = null;
  let dataBytes = -1;
  while (pos + 8 <= bytes.length) {
    const id = tag(bytes, pos);
    const size = view.getUint32(pos + 4, true);
    const body = pos + 8;
    if (id === "fmt ") {
      if (size < 16 || body + 16 > bytes.length) return null;
      let code = view.getUint16(body, true);
      if (code === 0xfffe && size >= 26) code = view.getUint16(body + 24, true); // WAVE_FORMAT_EXTENSIBLE
      fmt = { code, channels: view.getUint16(body + 2, true), rate: view.getUint32(body + 4, true), blockAlign: view.getUint16(body + 12, true), bits: view.getUint16(body + 14, true) };
    } else if (id === "data") {
      // Los WAV en streaming pueden declarar 0xFFFFFFFF: se toma lo que realmente hay.
      dataBytes = Math.min(size, bytes.length - body);
      break;
    }
    pos = body + size + (size % 2);
  }
  if (!fmt || dataBytes < 0) return null;
  if (fmt.code !== 1 && fmt.code !== 3) return null;
  if (fmt.channels < 1 || fmt.channels > 2 || fmt.rate < 8000 || fmt.rate > 192000 || fmt.blockAlign < 1) return null;
  if (![16, 24, 32].includes(fmt.bits)) return null;
  const durationSec = dataBytes / fmt.blockAlign / fmt.rate;
  if (!(durationSec > 0)) return null;
  return { sampleRate: fmt.rate, channels: fmt.channels, bitDepth: fmt.bits, durationSec, format: fmt.code === 3 ? "float" : "pcm" };
}

/** ¿Parece un MP3 (ID3 o sincronía de trama)? La duración la informa el nodo. */
export function looksLikeMp3(b: Uint8Array): boolean {
  if (b.length < 4) return false;
  if (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) return true;
  return b[0] === 0xff && (b[1]! & 0xe0) === 0xe0;
}
