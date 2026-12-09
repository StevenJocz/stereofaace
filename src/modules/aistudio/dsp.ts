/**
 * Procesado de audio puro (sin navegador ni Node): sirve al Editor y al Jingle Studio y se prueba con exactitud.
 * Todo opera sobre `Pcm` (1–2 canales Float32 a una misma frecuencia). La sonoridad sigue ITU-R BS.1770-4
 * (ponderación K y compuerta de −70 LUFS / −10 LU); el «pico» es de muestra, no true peak.
 */
export type Pcm = { sampleRate: number; channels: Float32Array[] };

export const dbToGain = (db: number): number => 10 ** (db / 20);
export const gainToDb = (g: number): number => (g > 0 ? 20 * Math.log10(g) : -Infinity);
export const durationOf = (p: Pcm): number => (p.channels[0]?.length ?? 0) / p.sampleRate;

export function makePcm(sampleRate: number, channels: number, seconds: number): Pcm {
  const n = Math.max(0, Math.round(seconds * sampleRate));
  return { sampleRate, channels: Array.from({ length: channels }, () => new Float32Array(n)) };
}

export function toStereo(p: Pcm): Pcm {
  if (p.channels.length >= 2) return { sampleRate: p.sampleRate, channels: [p.channels[0]!, p.channels[1]!] };
  return { sampleRate: p.sampleRate, channels: [p.channels[0]!, p.channels[0]!] };
}

export function peakDb(p: Pcm): number {
  let m = 0;
  for (const c of p.channels) for (let i = 0; i < c.length; i++) m = Math.max(m, Math.abs(c[i]!));
  return gainToDb(m);
}

// ------------------------------------------------------------------ sonoridad (LUFS)
type Biquad = { b0: number; b1: number; b2: number; a1: number; a2: number };

function kStages(fs: number): [Biquad, Biquad] {
  const f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196;
  let K = Math.tan((Math.PI * f0) / fs);
  const Vh = 10 ** (G / 20), Vb = Vh ** 0.4996667741545416;
  let a0 = 1 + K / Q + K * K;
  const shelf: Biquad = { b0: (Vh + (Vb * K) / Q + K * K) / a0, b1: (2 * (K * K - Vh)) / a0, b2: (Vh - (Vb * K) / Q + K * K) / a0, a1: (2 * (K * K - 1)) / a0, a2: (1 - K / Q + K * K) / a0 };
  const f1 = 38.13547087602444, Q1 = 0.5003270373238773;
  K = Math.tan((Math.PI * f1) / fs);
  a0 = 1 + K / Q1 + K * K;
  const hp: Biquad = { b0: 1, b1: -2, b2: 1, a1: (2 * (K * K - 1)) / a0, a2: (1 - K / Q1 + K * K) / a0 };
  return [shelf, hp];
}

function filter(x: Float32Array, f: Biquad): Float64Array {
  const y = new Float64Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const xi = x[i]!;
    const yi = f.b0 * xi + f.b1 * x1 + f.b2 * x2 - f.a1 * y1 - f.a2 * y2;
    y[i] = yi;
    x2 = x1; x1 = xi; y2 = y1; y1 = yi;
  }
  return y;
}

/** Sonoridad integrada en LUFS; `null` si el audio es más corto que un bloque (400 ms) o está en silencio. */
export function integratedLufs(p: Pcm): number | null {
  const fs = p.sampleRate;
  const block = Math.round(0.4 * fs), step = Math.round(0.1 * fs);
  const n = p.channels[0]?.length ?? 0;
  if (n < block) return null;
  const [shelf, hp] = kStages(fs);
  // energía acumulada por canal (suma de cuadrados) para obtener cada bloque en O(1)
  const cums = p.channels.slice(0, 2).map((c) => {
    const y = filter(Float32Array.from(filter(c, shelf)), hp);
    const cum = new Float64Array(y.length + 1);
    for (let i = 0; i < y.length; i++) cum[i + 1] = cum[i]! + y[i]! * y[i]!;
    return cum;
  });
  const z: number[] = [];
  for (let s = 0; s + block <= n; s += step) {
    let sum = 0;
    for (const cum of cums) sum += (cum[s + block]! - cum[s]!) / block;
    z.push(sum);
  }
  const lk = (e: number) => -0.691 + 10 * Math.log10(e);
  const abs = z.filter((e) => e > 0 && lk(e) > -70);
  if (abs.length === 0) return null;
  const rel = lk(abs.reduce((a, b) => a + b, 0) / abs.length) - 10;
  const kept = abs.filter((e) => lk(e) > rel);
  if (kept.length === 0) return null;
  return lk(kept.reduce((a, b) => a + b, 0) / kept.length);
}

// ------------------------------------------------------------------ operaciones
const map = (p: Pcm, f: (c: Float32Array) => Float32Array): Pcm => ({ sampleRate: p.sampleRate, channels: p.channels.map(f) });

export function trim(p: Pcm, startSec: number, endSec: number): Pcm {
  const n = p.channels[0]?.length ?? 0;
  const a = Math.min(n, Math.max(0, Math.round(startSec * p.sampleRate)));
  const b = Math.min(n, Math.max(a, Math.round(endSec * p.sampleRate)));
  return map(p, (c) => c.slice(a, b));
}

/** Fundidos de entrada y salida con curva de coseno (sin clics). */
export function fade(p: Pcm, inSec: number, outSec: number): Pcm {
  return map(p, (c) => {
    const out = new Float32Array(c);
    const n = out.length;
    const fi = Math.min(n, Math.round(inSec * p.sampleRate)), fo = Math.min(n, Math.round(outSec * p.sampleRate));
    for (let i = 0; i < fi; i++) out[i]! *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fi);
    for (let i = 0; i < fo; i++) out[n - 1 - i]! *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fo);
    return out;
  });
}

export function applyGain(p: Pcm, db: number): Pcm {
  const g = dbToGain(db);
  return map(p, (c) => c.map((v) => v * g));
}

export type NormalizeResult = { pcm: Pcm; lufsBefore: number | null; lufsAfter: number | null; peakAfterDb: number; gainDb: number; limitedByCeiling: boolean };

/** Lleva el audio a `targetLufs` sin pasar de `ceilingDb`: si el pico no cabe, baja la ganancia en vez de recortar. */
export function normalizeToLufs(p: Pcm, targetLufs: number | null, ceilingDb = -1): NormalizeResult {
  const before = integratedLufs(p);
  let gain = targetLufs != null && before != null ? targetLufs - before : 0;
  let limited = false;
  const peak = peakDb(p);
  if (Number.isFinite(peak) && peak + gain > ceilingDb) {
    gain = ceilingDb - peak;
    limited = targetLufs != null;
  }
  const pcm = gain === 0 ? p : applyGain(p, gain);
  return { pcm, lufsBefore: before, lufsAfter: integratedLufs(pcm), peakAfterDb: peakDb(pcm), gainDb: gain, limitedByCeiling: limited };
}

// ------------------------------------------------------------------ jingle: voz sobre una cama musical
export type JingleOptions = {
  /** Segundo (de la mezcla) en que entra la voz. */
  voiceStartSec: number;
  bedGainDb: number;
  /** Cuánto baja la cama mientras habla la voz (dB, negativo). */
  duckDb: number;
  attackMs: number;
  releaseMs: number;
  /** Cola de música tras terminar la voz. */
  tailSec: number;
  bedFadeInSec: number;
  bedFadeOutSec: number;
  voiceGainDb: number;
  ceilingDb: number;
};
export const DEFAULT_JINGLE: JingleOptions = { voiceStartSec: 1, bedGainDb: -6, duckDb: -12, attackMs: 40, releaseMs: 400, tailSec: 2, bedFadeInSec: 0.3, bedFadeOutSec: 1.5, voiceGainDb: 0, ceilingDb: -1 };

export type JingleMix = { pcm: Pcm; durationSec: number; bedShortBySec: number; duckedFraction: number; peakDb: number; lufs: number | null };

/** Actividad de la voz: envolvente RMS de 20 ms con umbral −45 dBFS y 150 ms de retención. */
function voiceActivity(voice: Float32Array, sr: number): Uint8Array {
  const win = Math.max(1, Math.round(0.02 * sr)), hold = Math.round(0.15 * sr), thr = dbToGain(-45) ** 2;
  const act = new Uint8Array(voice.length);
  let acc = 0, last = -Infinity;
  for (let i = 0; i < voice.length; i++) {
    acc += voice[i]! * voice[i]!;
    if (i >= win) acc -= voice[i - win]! * voice[i - win]!;
    if (acc / Math.min(i + 1, win) > thr) last = i;
    act[i] = i - last <= hold ? 1 : 0;
  }
  return act;
}

export function mixJingle(voiceIn: Pcm, bedIn: Pcm, opt: Partial<JingleOptions> = {}): JingleMix {
  const o = { ...DEFAULT_JINGLE, ...opt };
  if (voiceIn.sampleRate !== bedIn.sampleRate) throw new Error("La voz y la cama deben tener la misma frecuencia de muestreo.");
  const sr = voiceIn.sampleRate;
  const voice = toStereo(voiceIn), bed = toStereo(bedIn);
  const vStart = Math.round(Math.max(0, o.voiceStartSec) * sr);
  const total = vStart + voice.channels[0]!.length + Math.round(Math.max(0, o.tailSec) * sr);
  const out = makePcm(sr, 2, total / sr);

  // envolvente de ducking (por muestra, suavizada con ataque y relajación de un polo)
  const act = voiceActivity(voice.channels[0]!, sr);
  const target = dbToGain(o.duckDb), aA = Math.exp(-1 / (Math.max(1, o.attackMs) * 0.001 * sr)), aR = Math.exp(-1 / (Math.max(1, o.releaseMs) * 0.001 * sr));
  let env = 1, ducked = 0;
  const bedLen = bed.channels[0]!.length, usable = Math.min(bedLen, total);
  const fi = Math.round(o.bedFadeInSec * sr), fo = Math.round(Math.min(o.bedFadeOutSec, usable / sr) * sr), bg = dbToGain(o.bedGainDb), vg = dbToGain(o.voiceGainDb);
  for (let i = 0; i < total; i++) {
    const vi = i - vStart;
    const talking = vi >= 0 && vi < act.length && act[vi] === 1;
    const goal = talking ? target : 1;
    env = goal < env ? goal + (env - goal) * aA : goal + (env - goal) * aR;
    if (talking) ducked++;
    for (let c = 0; c < 2; c++) {
      let s = 0;
      if (i < usable) {
        let g = bg * env;
        if (i < fi) g *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fi);
        const left = usable - 1 - i;
        if (left < fo) g *= 0.5 - 0.5 * Math.cos((Math.PI * left) / fo);
        s += bed.channels[c]![i]! * g;
      }
      if (vi >= 0 && vi < voice.channels[0]!.length) s += voice.channels[c]![vi]! * vg;
      out.channels[c]![i] = s;
    }
  }
  // techo: si se pasa, se baja el conjunto (no se recorta)
  const pk = peakDb(out);
  const final = Number.isFinite(pk) && pk > o.ceilingDb ? applyGain(out, o.ceilingDb - pk) : out;
  return { pcm: final, durationSec: total / sr, bedShortBySec: Math.max(0, (total - bedLen) / sr), duckedFraction: act.length ? ducked / act.length : 0, peakDb: peakDb(final), lufs: integratedLufs(final) };
}

// ------------------------------------------------------------------ WAV
/** WAV PCM de 16 o 24 bits, entrelazado. */
export function encodeWav(p: Pcm, bits: 16 | 24 = 24): Uint8Array {
  const ch = p.channels.length, n = p.channels[0]?.length ?? 0, bytes = bits / 8;
  const buf = new ArrayBuffer(44 + n * ch * bytes);
  const v = new DataView(buf);
  const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); v.setUint32(4, 36 + n * ch * bytes, true); w(8, "WAVE"); w(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true); v.setUint32(24, p.sampleRate, true);
  v.setUint32(28, p.sampleRate * ch * bytes, true); v.setUint16(32, ch * bytes, true); v.setUint16(34, bits, true);
  w(36, "data"); v.setUint32(40, n * ch * bytes, true);
  const max = bits === 16 ? 32767 : 8388607;
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < ch; c++) {
      const s = Math.round(Math.max(-1, Math.min(1, p.channels[c]![i]!)) * max);
      if (bits === 16) v.setInt16(o, s, true);
      else { v.setUint8(o, s & 0xff); v.setUint8(o + 1, (s >> 8) & 0xff); v.setUint8(o + 2, (s >> 16) & 0xff); }
      o += bytes;
    }
  }
  return new Uint8Array(buf);
}

/** Envolvente de picos para dibujar la forma de onda. */
export function peaksOf(p: Pcm, bars: number): number[] {
  const c = p.channels[0] ?? new Float32Array(0);
  const size = Math.max(1, Math.floor(c.length / bars));
  const out: number[] = [];
  for (let b = 0; b < bars; b++) {
    let m = 0;
    for (let j = b * size; j < Math.min(c.length, (b + 1) * size); j++) m = Math.max(m, Math.abs(c[j]!));
    out.push(m);
  }
  const top = Math.max(...out, 1e-6);
  return out.map((x) => x / top);
}
