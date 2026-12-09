import { describe, expect, it } from "vitest";
import { applyGain, DEFAULT_JINGLE, durationOf, encodeWav, fade, integratedLufs, makePcm, mixJingle, normalizeToLufs, peakDb, trim, type Pcm } from "@/modules/aistudio/dsp";
import { parseWav } from "@/modules/aistudio/wav";

const SR = 48000;
const sine = (seconds: number, freq = 997, amp = 0.1, channels = 1, sr = SR): Pcm => {
  const p = makePcm(sr, channels, seconds);
  for (const c of p.channels) for (let i = 0; i < c.length; i++) c[i] = Math.sin((2 * Math.PI * freq * i) / sr) * amp;
  return p;
};
/** Voz simulada: ráfagas de tono de 0,5 s con silencios de 0,5 s. */
const speech = (seconds: number): Pcm => {
  const p = sine(seconds, 220, 0.3);
  const c = p.channels[0]!;
  for (let i = 0; i < c.length; i++) if (Math.floor(i / (SR * 0.5)) % 2 === 1) c[i] = 0;
  return p;
};

describe("sonoridad ITU-R BS.1770", () => {
  it("un seno de 997 Hz a −20 dBFS de pico mide −23.0 LUFS en un canal y −20.0 en dos (el +0.691 de la ponderación K cancela el −0.691 de la norma)", () => {
    expect(integratedLufs(sine(3))!).toBeCloseTo(-23.0, 1);
    expect(integratedLufs(sine(3, 997, 0.1, 2))!).toBeCloseTo(-20.0, 1);
  });
  it("subir la ganancia sube la sonoridad exactamente igual", () => {
    const a = integratedLufs(sine(3))!;
    expect(integratedLufs(applyGain(sine(3), 6.0206))! - a).toBeCloseTo(6.0206, 2);
  });
  it("la compuerta ignora el silencio y devuelve null si no hay nada que medir", () => {
    const withSilence = makePcm(SR, 1, 6);
    withSilence.channels[0]!.set(sine(3).channels[0]!);
    expect(integratedLufs(withSilence)!).toBeCloseTo(integratedLufs(sine(3))!, 0); // los bloques de la frontera sesgan unas décimas, como en la norma
    expect(integratedLufs(makePcm(SR, 1, 3))).toBeNull();
    expect(integratedLufs(sine(0.2))).toBeNull();
  });
  it("funciona con otras frecuencias de muestreo", () => {
    expect(integratedLufs(sine(3, 997, 0.1, 1, 44100))!).toBeCloseTo(integratedLufs(sine(3))!, 0);
  });
});

describe("recorte, fundidos y normalización", () => {
  it("recorta por segundos y fija los límites", () => {
    const t = trim(sine(4), 1, 2.5);
    expect(durationOf(t)).toBeCloseTo(1.5, 3);
    expect(durationOf(trim(sine(1), -5, 99))).toBeCloseTo(1, 3);
    expect(durationOf(trim(sine(1), 0.8, 0.2))).toBe(0);
  });
  it("los fundidos parten y terminan en silencio sin tocar el centro", () => {
    const f = fade(sine(2, 997, 0.5), 0.5, 0.5).channels[0]!;
    expect(Math.abs(f[0]!)).toBeLessThan(1e-3);
    expect(Math.abs(f[f.length - 1]!)).toBeLessThan(1e-3);
    expect(Math.abs(f[SR + 12]!)).toBeGreaterThan(0.1); // fuera de un cruce por cero del seno
  });
  it("lleva al objetivo y respeta el techo de pico", () => {
    const r = normalizeToLufs(sine(3), -16, -1);
    expect(r.lufsAfter!).toBeCloseTo(-16, 1);
    expect(r.limitedByCeiling).toBe(false);
    const hot = normalizeToLufs(speech(6), -3, -1); // tan alto que el pico no cabe: baja la ganancia en vez de recortar
    expect(hot.peakAfterDb).toBeLessThanOrEqual(-0.99);
    expect(hot.limitedByCeiling).toBe(true);
    expect(hot.lufsAfter!).toBeLessThan(-3);
    expect(normalizeToLufs(sine(3), null).gainDb).toBe(0);
  });
});

describe("jingle: voz sobre una cama", () => {
  const bed = sine(12, 110, 0.4, 2);
  const voice = speech(4);

  it("baja la cama mientras habla la voz y la devuelve después", () => {
    const m = mixJingle(voice, bed, { voiceStartSec: 1, bedGainDb: 0, duckDb: -12, tailSec: 3, bedFadeInSec: 0, bedFadeOutSec: 0.5, voiceGainDb: -60 });
    const c = m.pcm.channels[0]!;
    const rms = (from: number, to: number) => {
      let s = 0;
      for (let i = Math.round(from * SR); i < Math.round(to * SR); i++) s += c[i]! * c[i]!;
      return Math.sqrt(s / ((to - from) * SR));
    };
    const before = rms(0.2, 0.9), talking = rms(1.1, 1.4), after = rms(7.2, 7.8);
    expect(20 * Math.log10(talking / before)).toBeCloseTo(-12, 0); // la voz va casi muda (−60 dB) para medir solo la cama
    expect(20 * Math.log10(after / before)).toBeGreaterThan(-1);
    expect(m.durationSec).toBeCloseTo(1 + 4 + 3, 3);
    expect(m.duckedFraction).toBeGreaterThan(0.4);
  });
  it("la duración es entrada + voz + cola; si la cama es corta lo avisa; cuida el techo", () => {
    const short = mixJingle(voice, sine(3, 110, 0.4, 2), { tailSec: 2 });
    expect(short.durationSec).toBeCloseTo(7, 3);
    expect(short.bedShortBySec).toBeCloseTo(4, 3);
    const loud = mixJingle(voice, sine(12, 110, 0.95, 2), { bedGainDb: 6, ceilingDb: -1 });
    expect(loud.peakDb).toBeLessThanOrEqual(-0.99);
  });
  it("exige la misma frecuencia de muestreo", () => {
    expect(() => mixJingle(sine(1, 220, 0.3, 1, 44100), bed)).toThrow(/frecuencia/);
    expect(DEFAULT_JINGLE.duckDb).toBeLessThan(0);
  });
});

describe("WAV", () => {
  it("el servidor lee lo que genera el navegador (16 y 24 bits, mono y estéreo)", () => {
    for (const [bits, ch] of [[16, 1], [24, 1], [24, 2]] as const) {
      const wav = parseWav(encodeWav(sine(1.5, 440, 0.5, ch), bits));
      expect(wav).toMatchObject({ sampleRate: SR, channels: ch, bitDepth: bits });
      expect(wav!.durationSec).toBeCloseTo(1.5, 2);
    }
  });
  it("no recorta valores fuera de rango y conserva el pico", () => {
    const hot = makePcm(SR, 1, 0.1);
    hot.channels[0]!.fill(2);
    expect(peakDb(hot)).toBeCloseTo(6.02, 1);
    expect(() => encodeWav(hot, 16)).not.toThrow();
  });
});
