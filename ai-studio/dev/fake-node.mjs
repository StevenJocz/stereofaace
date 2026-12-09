#!/usr/bin/env node
/**
 * Nodo SIMULADO para desarrollar y revisar la interfaz sin GPU ni Python.
 * Habla el mismo protocolo que el nodo real, pero «sintetiza» un tono (NO es voz).
 *
 *   STEREOFACE_URL=http://localhost:3100 STEREOFACE_NODE_TOKEN=sfn_... node ai-studio/dev/fake-node.mjs
 */
const base = (process.env.STEREOFACE_URL ?? "http://localhost:3000").replace(/\/$/, "") + "/api/ai-studio/node";
const token = process.env.STEREOFACE_NODE_TOKEN;
if (!token) throw new Error("Falta STEREOFACE_NODE_TOKEN");
const H = { authorization: `Bearer ${token}`, "content-type": "application/json" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = (path, init = {}) => fetch(base + path, { ...init, headers: { ...H, ...(init.headers ?? {}) } });
let active = null;

const status = () => ({
  version: "0.1.0-fake",
  platform: "simulado",
  gpu: { name: "RTX 5060 Ti (simulada)", vramTotalMb: 8192, vramFreeMb: active ? 3400 : 7600, tempC: active ? 61 : 38, utilPct: active ? 74 : 2 },
  cpuPct: 12, ramTotalMb: 16384, ramFreeMb: 9000, diskFreeGb: 420,
  loadedProvider: active ? "mock" : null, activeJobId: active,
  providers: [
    { id: "mock", kind: "tts", available: true },
    { id: "kokoro", kind: "tts", available: true },
    { id: "chatterbox", kind: "tts", available: false, reason: "Paquete chatterbox-tts no instalado" },
  ],
});

function wav(seconds, rate = 48000) {
  const n = Math.floor(seconds * rate), buf = Buffer.alloc(44 + n * 3);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 3, 4); buf.write("WAVEfmt ", 8); buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 3, 28);
  buf.writeUInt16LE(3, 32); buf.writeUInt16LE(24, 34); buf.write("data", 36); buf.writeUInt32LE(n * 3, 40);
  for (let i = 0; i < n; i++) {
    const t = i / rate, syl = 0.5 + 0.5 * Math.sin(2 * Math.PI * 3.6 * t), fade = Math.min(1, t * 20, (seconds - t) * 20);
    const v = Math.round((Math.sin(2 * Math.PI * 130 * t) * 0.5 + Math.sin(2 * Math.PI * 262 * t) * 0.2 + Math.sin(2 * Math.PI * 520 * t) * 0.08) * syl * fade * 0.35 * 8388607);
    buf.writeIntLE(v, 44 + i * 3, 3);
  }
  return buf;
}

async function run(job) {
  active = job.id;
  const { text, variations = 1 } = job.params;
  const seconds = Math.max(1.5, Math.min(12, text.length * 0.07));
  for (let v = 0; v < variations; v++) {
    for (let p = 0; p <= 100; p += 20) {
      const r = await (await call(`/jobs/${job.id}/progress`, { method: "POST", body: JSON.stringify({ progress: Math.round(((v + p / 100) / variations) * 90), message: `Versión ${v + 1}/${variations} · simulando` }) })).json();
      if (r.cancel) { await call(`/jobs/${job.id}/fail`, { method: "POST", body: JSON.stringify({ error: "Cancelado", cancelled: true, retryable: false }) }); active = null; return; }
      await sleep(700);
    }
    const q = (fmt) => new URLSearchParams({ variant: String(v), format: fmt, seed: String(1000 + v), lufs: "-16.1", truePeakDb: "-1.3", durationSec: String(seconds) });
    await call(`/jobs/${job.id}/assets?${q("wav")}`, { method: "PUT", body: wav(seconds + v * 0.2), headers: { "content-type": "application/octet-stream" } });
    await call(`/jobs/${job.id}/assets?${q("mp3")}`, { method: "PUT", body: Buffer.concat([Buffer.from("ID3\x04\0\0\0\0\0\0"), Buffer.alloc(40000, 0xff)]), headers: { "content-type": "application/octet-stream" } });
  }
  await call(`/jobs/${job.id}/complete`, { method: "POST", body: JSON.stringify({ metrics: { model: "Sintetizador de pruebas", device: "RTX 5060 Ti (simulada)", genSeconds: 4.2, rtf: 0.35, vramPeakMb: 3480 } }) });
  active = null;
}

setInterval(async () => { try { await call("/heartbeat", { method: "POST", body: JSON.stringify(status()) }); } catch {} }, 8000);
for (;;) {
  try {
    await call("/heartbeat", { method: "POST", body: JSON.stringify(status()) });
    const res = await call("/claim", { method: "POST", body: JSON.stringify({ providers: ["mock", "kokoro"], loadedProvider: null }) });
    if (res.status === 200) await run((await res.json()).job);
    else if (res.status === 401) throw new Error("Token no válido");
  } catch (e) { console.error(e.message); }
  await sleep(2500);
}
