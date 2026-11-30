// Turns the launch captures (capture-launch.mjs) into "Relay — From Request to Resolution": about three minutes,
// caption-led, with the real recording of the call and no generated voice. The user's own narration can be mixed in
// later (docs/demo/LAUNCH_SCRIPT.md has the script, timed to this cut).
//
// Usage (from app/e2e): node demo/make-launch.mjs <workDir> <output.mp4> [--timeline-only]
// <workDir> is capture-launch.mjs's output folder; it also needs audio/call.wav (trim-audio.mjs from the recording).
//
// Footage is never altered. A scene can be trimmed at its start and end, and long stretches play up to 1.5 times
// faster (each sped-up scene says so in timeline.json). The call is played at its real speed, from its first word.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { page, renderCards } from "./cards.mjs";
import { toSrt, toVtt } from "./timeline.mjs";

const [work, output] = process.argv.slice(2);
if (!work || !output) throw new Error("usage: make-launch.mjs <workDir> <output.mp4> [--timeline-only]");
const here = dirname(fileURLToPath(import.meta.url));
const read = (p) => JSON.parse(readFileSync(p, "utf-8").replace(/^﻿/, ""));
const facts = existsSync(join(work, "facts.json")) ? read(join(work, "facts.json")) : {};
const vendor = facts.vendorName ?? "Harbour Plumbing & Drain";
const contractor = /Northside/.test(vendor) ? { name: "Sam", firm: vendor } : { name: "Jo", firm: vendor };
const CALL_SECONDS = Number(process.env.CALL_SECONDS ?? 82.6); // up to "Is there anything else I can help with?"

// [seconds into the scene, seconds shown, text]. Short, plain, one idea each.
const SCENES = [
  {
    dir: "01-open",
    device: "phone",
    seconds: 11,
    title: { text: "Relay", sub: "From request to resolution", from: 0.2, to: 4.6 },
    side: { role: "Resident · Maple Court, 4B", name: "Priya", note: "Her shower head just came off. She opens Relay on her phone." },
    captions: [[5.0, 5.6, "Priya's shower head just came off. She opens Relay and taps to talk."]],
  },
  {
    dir: "02-call",
    device: "phone",
    range: { mark: "call-start", before: 1.2, after: CALL_SECONDS + 0.4 },
    side: { role: "Resident · on a call with Relay", name: "Priya", note: "Relay asks what it needs, checks for danger, reads it back, and files only when she confirms." },
    badge: "Replay of a real call · audio as recorded",
    audio: { src: "audio/call.wav", offset: 1.2 },
    captions: [],
  },
  {
    dir: "03-tracking",
    device: "phone",
    seconds: 6,
    side: { role: "Resident", name: "Priya", note: "Filed by the server, not the model. She can see who has it and what happens next." },
    captions: [[0.5, 5.3, "The report is filed by Relay's server. Priya can follow every step."]],
  },
  {
    dir: "04-manager",
    device: "browser",
    url: "relay · Morgan · Maple Court",
    seconds: 28,
    label: "Morgan · property manager",
    captions: [
      [0.6, 5.4, "Morgan, the property manager, sees what needs her first."],
      [6.4, 4.8, "What Priya reported, as she confirmed it on the call,"],
      [11.4, 4.6, "kept apart from what Relay understood, and why it is urgent."],
      [16.2, 6.0, "Relay suggests an approved plumber. Nothing is sent until Morgan chooses."],
      [22.4, 5.2, "One click sends the job offer."],
    ],
  },
  {
    dir: "05-accept",
    device: "phone",
    seconds: 15,
    side: { role: `Contractor · ${contractor.firm}`, name: contractor.name, note: "Gets the offer on the phone." },
    captions: [
      [0.6, 7, `${contractor.name} opens the offer, quotes $280,`],
      [7.8, 6.8, "and proposes two visit times."],
    ],
  },
  {
    dir: "06-approve",
    device: "browser",
    url: "relay · Morgan · RLY-1485",
    seconds: 9,
    label: "Morgan · property manager",
    captions: [[0.5, 8.3, "$280 is over the building's $250 limit, so the money decision goes to Morgan. Never to the AI."]],
  },
  {
    dir: "07-time",
    device: "phone",
    seconds: 7,
    side: { role: "Resident", name: "Priya", note: "Picks a time that works." },
    captions: [[0.5, 6.3, "Priya picks a time, and the visit is confirmed for everyone."]],
  },
  {
    dir: "08-work",
    device: "phone",
    seconds: 10,
    side: { role: `Contractor · ${contractor.firm}`, name: contractor.name, note: "Does the work and records what was done." },
    captions: [[0.5, 9.2, `${contractor.name} does the repair and records exactly what was done.`]],
  },
  {
    dir: "09-confirm",
    device: "phone",
    seconds: 9,
    side: { role: "Resident", name: "Priya", note: "Only she can say it is fixed." },
    captions: [
      [0.5, 4.4, "Finished work isn't the same as a solved problem."],
      [5.0, 3.8, "Only Priya can confirm the fix."],
    ],
  },
  {
    dir: "10-record",
    device: "browser",
    url: "relay · Morgan · RLY-1485",
    seconds: 11,
    label: "Morgan · property manager",
    captions: [[0.6, 10, "One report, three people, one case. Every step on the record."]],
  },
  { card: "end", seconds: 5.5 },
];

const cards = [
  {
    id: "end",
    html: page(
      `<div class="brand"><div class="logo">R</div>Relay</div>
      <div style="margin-top:190px">
        <h1 style="font-size:104px">Relay</h1>
        <p class="lead" style="margin-top:26px;font-size:48px;color:#d6dde4">From request to resolution.</p>
        <p style="margin-top:72px;font:500 32px 'IBM Plex Mono',monospace;color:#e8590c">github.com/elaineh16/yc-hackathon</p>
      </div>`,
      `<span>Recorded from the running app. The call is a real call, replayed over its recording.</span><span>Accounts and buildings are fictional</span>`,
    ),
  },
];

const FADE = 0.5;
const clips = [];
const captions = [];
const audio = [];
const images = [];
let t = 0;
for (const [n, sc] of SCENES.entries()) {
  if (sc.card) {
    images.push(`cards/${sc.card}.png`);
    clips.push({ id: `c${n}`, image: `cards/${sc.card}.png`, start: t, duration: sc.seconds, fadeIn: FADE, quiet: true });
    t += sc.seconds;
    continue;
  }
  const m = read(join(work, sc.dir, "manifest.json"));
  const t0 = m.started;
  const end = m.ended - t0;
  let from = 0.6;
  let to = end - 0.4;
  if (sc.range) {
    const at = m.marks.find((x) => x.label === sc.range.mark);
    if (!at) throw new Error(`no mark ${sc.range.mark} in ${sc.dir}`);
    from = at.t - t0 - sc.range.before;
    to = at.t - t0 + sc.range.after;
  }
  const footage = to - from;
  const rate = sc.seconds && footage > sc.seconds ? Math.min(1.5, footage / sc.seconds) : 1;
  const duration = footage / rate;
  const segments = [{ from, to, rate }];
  const toOut = (src) => (src - from) / rate;
  const zooms = [];
  let free = 0;
  for (const f of m.marks.filter((x) => x.focus)) {
    const src = f.t - t0;
    if (src < from || src > to) continue;
    if (f.focus.y < 0 || f.focus.x + f.focus.w < 0) continue; // its target had scrolled out of view: no zoom
    const at = toOut(src) + 0.25;
    if (at < free) continue;
    const d = Math.min(4.2, duration - at - 0.3);
    if (d < 1.6) continue;
    zooms.push({ at, dur: d, rect: f.focus });
    free = at + d + 0.2;
  }
  const frames = m.frames.map((f) => ({ file: f.file, t: f.t }));
  clips.push({ id: `s${n}`, dir: sc.dir, frames, t0, segments, device: sc.device, url: sc.url, label: sc.label, side: sc.side, badge: sc.badge, title: sc.title, zooms, start: t, duration, fadeIn: n ? FADE : 0, rate: Number(rate.toFixed(2)) });
  for (const [at, d, text] of sc.captions) captions.push({ start: t + at, end: t + Math.min(at + d, duration - 0.2), text });
  if (sc.audio) audio.push({ src: sc.audio.src, at: t + sc.audio.offset / rate });
  t += duration;
}
const tl = { width: 1920, height: 1080, duration: t + 0.3, preroll: 4, output: "relay-launch-demo.mp4", videoBitsPerSecond: 6_000_000, clips, audio, captions, images };
writeFileSync(join(work, "timeline.json"), JSON.stringify(tl));
console.log(`timeline: ${tl.duration.toFixed(1)} s, ${clips.length} clips, ${captions.length} captions; rates: ${clips.filter((c) => c.rate).map((c) => `${c.dir} ${c.rate}x`).join(", ")}`);
if (process.argv.includes("--timeline-only")) process.exit(0);
await renderCards(cards, join(work, "cards"));
execFileSync(process.execPath, [join(here, "render.mjs"), work, "timeline.json", output], { stdio: "inherit" });
const { timelineStart } = read(`${output}.json`);
writeFileSync(output.replace(/\.mp4$/, ".srt"), toSrt(captions, timelineStart));
writeFileSync(output.replace(/\.mp4$/, ".vtt"), toVtt(captions, timelineStart));
