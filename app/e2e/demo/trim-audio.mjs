// Cuts a stretch of a recording into a WAV, decoded and re-encoded by Chrome's Web Audio (no external tools).
// The words are not changed: only the start and end are cut, with a short fade-out so the cut does not click.
// Usage (from app/e2e): node demo/trim-audio.mjs <in.mp3|wav> <out.wav> <fromSeconds> <toSeconds>
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const [input, output, from, to] = process.argv.slice(2);
if (!input || !output) throw new Error("usage: trim-audio.mjs <in> <out.wav> <from> <to>");
const browser = await chromium.launch({ channel: "chrome", headless: true });
const p = await browser.newPage();
const wav = await p.evaluate(
  async ({ b64, from, to }) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const ctx = new OfflineAudioContext(1, 48000, 48000);
    const buf = await ctx.decodeAudioData(bytes.buffer);
    const rate = 48000;
    const len = Math.round((to - from) * rate);
    const off = new OfflineAudioContext(1, len, rate);
    const src = off.createBufferSource();
    src.buffer = buf;
    const g = off.createGain();
    g.gain.setValueAtTime(1, Math.max(0, to - from - 0.6));
    g.gain.linearRampToValueAtTime(0, to - from);
    src.connect(g).connect(off.destination);
    src.start(0, from, to - from);
    const out = (await off.startRendering()).getChannelData(0);
    const pcm = new DataView(new ArrayBuffer(44 + out.length * 2));
    const w = (o, s) => [...s].forEach((ch, i) => pcm.setUint8(o + i, ch.charCodeAt(0)));
    w(0, "RIFF"); pcm.setUint32(4, 36 + out.length * 2, true); w(8, "WAVE"); w(12, "fmt ");
    pcm.setUint32(16, 16, true); pcm.setUint16(20, 1, true); pcm.setUint16(22, 1, true); pcm.setUint32(24, rate, true);
    pcm.setUint32(28, rate * 2, true); pcm.setUint16(32, 2, true); pcm.setUint16(34, 16, true); w(36, "data"); pcm.setUint32(40, out.length * 2, true);
    for (let i = 0; i < out.length; i++) pcm.setInt16(44 + i * 2, Math.max(-1, Math.min(1, out[i])) * 0x7fff, true);
    let s = "";
    const u8 = new Uint8Array(pcm.buffer);
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
    return btoa(s);
  },
  { b64: readFileSync(input).toString("base64"), from: Number(from ?? 0), to: Number(to) },
);
writeFileSync(output, Buffer.from(wav, "base64"));
console.log(`wrote ${output} (${Number(to) - Number(from ?? 0)} s)`);
await browser.close();
