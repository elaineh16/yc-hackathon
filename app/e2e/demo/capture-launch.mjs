// Records "Relay — From Request to Resolution" (the ~3-minute launch demo) from the real running app.
//
// One case from start to finish: RLY-1485, the report the user filed by voice in their own microphone test.
//   - The call: the real recording of that call (downloaded from the user's ElevenLabs workspace) plays over the
//     app's real voice screen. The screen is a REPLAY: the transcript lines Relay stored for that call are shown in
//     the voice screen's own markup at the moments they were spoken. The video labels it as a replay.
//   - Everything after the call is live interaction with the dev server, recorded as it happens: Relay AI's review
//     (the local model), the manager's decisions, the contractor, the resident.
//
// Before running: restore the database copy taken right after the microphone test, then run launch-rollback.sql
// (it returns RLY-1485 to the moment it was filed; see that file). Then start the server with the model on
// (v1.sh server). The recording must not reset data.
//
// Run (from app/e2e):  node demo/capture-launch.mjs <outDir> [--from N] [--to N]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { api, coordinatorIdle, DESKTOP, glide, launch, PHONE, scene, scrollTo, signIn, sleep, type, waitFor } from "./lib.mjs";

const OUT = process.argv[2] ?? "demo-out/launch";
const arg = (n, d) => (process.argv.indexOf(n) > 0 ? Number(process.argv[process.argv.indexOf(n) + 1]) : d);
const FROM = arg("--from", 0);
const TO = arg("--to", 99);
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
mkdirSync(OUT, { recursive: true });
const factsFile = join(OUT, "facts.json");
const facts = existsSync(factsFile) ? JSON.parse(readFileSync(factsFile, "utf-8")) : { scenes: {} };
const save = () => writeFileSync(factsFile, JSON.stringify(facts, null, 1));
const run = (n) => n >= FROM && n <= TO;

// The call, as Relay stored it (IntakeConversation.messages for RLY-1485), timed against the recording: an agent
// line appears when Relay starts speaking it, a resident line when the resident finishes (as the live screen does).
// Speech times were measured on the recording (50 ms RMS windows).
export const CALL = [
  { role: "agent", at: 0.3, end: 5.4, text: "Hi Priya, I'm Relay, an AI assistant for Maple Court Apartments. What's going on?" },
  { role: "user", at: 14.6, text: "Hi, Relay. So basically my washroom shower just came off." },
  { role: "agent", at: 16.1, end: 26.0, text: "Oh no, that sounds like a plumbing issue. Can you tell me a bit more—when you say the shower came off, do you mean the showerhead detached, or is something else broken?" },
  { role: "user", at: 35.3, text: "The shower head detached, and yeah, it's on the floor. And there's also, like, water on the floor as well." },
  { role: "agent", at: 36.4, end: 41.0, text: "Got it. Is the water still coming out now, or did it stop when the showerhead fell?" },
  { role: "user", at: 42.9, text: "Uh, it stopped." },
  { role: "agent", at: 44.1, end: 50.6, text: "Good. And just to check—is there any water near any electrical outlets or anything plugged in in the bathroom?" },
  { role: "user", at: 52.5, text: "No, not really, man." },
  { role: "agent", at: 53.4, end: 64.4, text: "Okay, thanks. So just to confirm what I'm hearing: your showerhead detached and fell to the floor, there's some water on the floor now, but the water has stopped coming out. Is that right?" },
  { role: "user", at: 65.7, text: "True." },
  { role: "agent", at: 66.5, end: 68.8, text: "Perfect. I'll file this report for you now." },
  { role: "agent", at: 69.5, end: 81.8, text: "Great! Your report is saved as RLY-one four eight five. The property manager has been notified and Relay is lining up a vendor. You can follow progress on the page. Is there anything else I can help with?" },
  { role: "user", at: 84.9, text: "No, not really, man. Thanks a lot. Appreciate it." },
  { role: "agent", at: 86.5, end: 89.8, text: "You're welcome, Priya! Take care, and we'll get that sorted for you." },
];
export const CALL_FILED_AT = 69.0; // submit_report returned (the agent read the result out from 69.5 s)
export const CALL_ENDS_AT = 91.0;

const browser = await launch();
const as = async (user, device) => {
  const p = await signIn(browser, user, device);
  p.__device = device;
  return p;
};
async function show(page, s, label, locator, ms = 4000, offset = 120) {
  await scrollTo(page, locator, offset);
  await sleep(700);
  await s.focus(label, locator);
  await sleep(ms);
}

// ───────────────────────── setup the video does not show ─────────────────────────
const found = (await api("morgan", "searchCases", { q: "RLY-1485", pageSize: 5 })).items.find((c) => c.ref === "RLY-1485");
if (!found) throw new Error("RLY-1485 is not in this database: restore the microphone-test copy and run launch-rollback.sql first.");
facts.caseId = found.id;
save();
if (FROM <= 3) {
  log("waiting for Relay AI's first review of RLY-1485");
  const c = await coordinatorIdle(facts.caseId, 900_000);
  facts.review = { assessment: c.ai?.assessment ?? null, proposals: (c.ai?.proposals ?? []).map((p) => ({ kind: p.kind, status: p.status, summary: p.summary, vendorName: p.vendorName ?? null })) };
  save();
  log("review:", JSON.stringify(facts.review.proposals));
}

// ───────────────────────── 1. The resident opens Relay on her phone ─────────────────────────
if (run(1)) {
  const priya = await as("priya", PHONE);
  await priya.goto("/my/report");
  await priya.getByRole("tab", { name: "Talk to Relay" }).waitFor();
  await sleep(1500);
  const s = await scene(priya, join(OUT, "01-open"), "open");
  await sleep(2600);
  await glide(priya, priya.getByRole("tab", { name: "Talk to Relay" }));
  await priya.getByRole("button", { name: "Start talking" }).waitFor();
  await sleep(1800);
  await s.focus("mic", priya.getByRole("button", { name: "Start talking" }), 60);
  await sleep(2600);
  await glide(priya, priya.getByRole("button", { name: "Start talking" }), { click: false });
  await sleep(900);
  await s.stop();
  await priya.context().close();
}

// ───────────────────────── 2. The call (a replay of the real call, over its real recording) ─────────────────────────
if (run(2)) {
  const priya = await as("priya", PHONE);
  await priya.goto("/my/report");
  await priya.getByRole("tab", { name: "Talk to Relay" }).click();
  await priya.getByRole("button", { name: "Start talking" }).waitFor();
  await sleep(1200);
  // Builds the voice screen's live state from its own markup (VoiceIntake.tsx), then plays the stored lines. It works
  // on a static copy of the page, with the live React page hidden underneath: React never sees the replay's changes,
  // and the copy's button starts nothing (no real call is made).
  await priya.evaluate(() => {
    const root = document.getElementById("root");
    const copy = document.createElement("div");
    copy.append(...[...root.childNodes].map((n) => n.cloneNode(true)));
    root.style.display = "none";
    document.body.appendChild(copy);
    const btn = copy.querySelector('button[aria-label="Start talking"]');
    const ring = btn.parentElement;
    const hero = ring.parentElement;
    const panel = hero.parentElement;
    const status = hero.querySelector("p.mt-3");
    const desc = hero.querySelector("p.mt-1");
    const PHONE_OFF =
      '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.1 13.9a14 14 0 0 0 3.732 2.668 1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2 18 18 0 0 1-12.728-5.272"/><path d="M22 2 2 22"/><path d="M4.76 13.582A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 .244.473"/></svg>';
    const MIC = btn.innerHTML;
    const pulse = document.createElement("span");
    pulse.setAttribute("aria-hidden", "true");
    const area = document.createElement("div");
    area.className = "scroll-mb-4 space-y-3 border-t border-line bg-paper/60 px-4 py-4 sm:px-5";
    const list = document.createElement("div");
    list.className = "max-h-[38dvh] space-y-2.5 overflow-y-auto sm:max-h-[46dvh]";
    const heroIdle = hero.className;
    const descIdle = desc.className;
    const follow = () => {
      list.scrollTo({ top: list.scrollHeight, behavior: "smooth" });
      area.scrollIntoView({ block: "nearest", behavior: "smooth" });
    };
    area.appendChild(list);
    window.__replay = {
      live(on) {
        if (on) {
          ring.insertBefore(pulse, btn);
          btn.className = "relative grid size-20 place-items-center rounded-full bg-danger text-white shadow-float transition-transform [&_svg]:size-7";
          btn.setAttribute("aria-label", "End call");
          btn.innerHTML = PHONE_OFF;
          desc.textContent = "Speak naturally. Relay asks what it needs, reads the details back, and files the report when you confirm.";
          hero.className = heroIdle.replace("pt-8 pb-6", "pt-5 pb-4 sm:pt-8 sm:pb-6");
          desc.className = `${descIdle} hidden sm:block`;
          panel.appendChild(area);
        } else {
          pulse.remove();
          btn.className = "relative grid size-20 place-items-center rounded-full bg-move text-white shadow-float transition-transform [&_svg]:size-7";
          btn.setAttribute("aria-label", "Start talking");
          btn.innerHTML = MIC;
          status.textContent = "Report filed";
          desc.textContent = "Describe the problem in your own words. Relay asks what it needs, reads it back, and files it with your property manager.";
          hero.className = heroIdle;
          desc.className = descIdle;
          follow();
        }
      },
      speaking(on) {
        pulse.className = "absolute inset-2 rounded-full animate-listen " + (on ? "bg-ai/25" : "bg-move/30");
        status.textContent = on ? "Relay is speaking" : "Listening";
      },
      line(role, text) {
        const p = document.createElement("p");
        p.className = "max-w-[85%] animate-rise rounded-2xl px-3.5 py-2.5 text-[15px] leading-relaxed " + (role === "user" ? "ml-auto rounded-br-md bg-ink text-white" : "rounded-bl-md border border-line bg-surface text-ink");
        p.textContent = text;
        list.appendChild(p);
        follow();
      },
      filed(message) {
        const n = document.createElement("div");
        n.className = "flex gap-3 rounded-lg border px-3.5 py-3 text-sm border-[#c3e2cb] bg-ok-soft text-ok animate-rise";
        n.innerHTML = '<div class="min-w-0"><div class="text-ink-2"></div></div>';
        n.querySelector(".text-ink-2").append(message + " ", Object.assign(document.createElement("button"), { className: "font-medium underline underline-offset-2", textContent: "Follow it" }));
        area.appendChild(n);
        follow();
      },
    };
  });
  const s = await scene(priya, join(OUT, "02-call"), "call");
  await sleep(1500);
  await glide(priya, priya.getByRole("button", { name: "Start talking" }), { click: true });
  await priya.evaluate(() => (window.__replay.live(true), window.__replay.speaking(false)));
  await sleep(700);
  s.mark("call-start");
  const t0 = Date.now();
  const at = (sec) => sleep(Math.max(0, t0 + sec * 1000 - Date.now()));
  const events = [];
  for (const l of CALL) {
    events.push({ t: l.at, fn: `window.__replay.line(${JSON.stringify(l.role)}, ${JSON.stringify(l.text)})` });
    if (l.role === "agent") {
      events.push({ t: l.at, fn: "window.__replay.speaking(true)" });
      events.push({ t: l.end, fn: "window.__replay.speaking(false)" });
    }
  }
  events.push({ t: CALL_FILED_AT, fn: `window.__replay.filed(${JSON.stringify("Your report is saved as RLY-1485. The property manager has been notified and Relay is lining up a vendor. You can follow progress on this page.")})` });
  events.sort((a, b) => a.t - b.t);
  for (const e of events) {
    await at(e.t);
    await priya.evaluate(e.fn);
  }
  await at(CALL_ENDS_AT - 1.2);
  await glide(priya, priya.getByRole("button", { name: "End call" }), { click: false, steps: 12 });
  await at(CALL_ENDS_AT);
  await priya.mouse.down();
  await priya.mouse.up();
  await priya.evaluate(() => window.__replay.live(false));
  s.mark("call-end");
  await sleep(2500);
  await s.stop();
  await priya.context().close();
}

// ───────────────────────── 3. Her request, on her phone ─────────────────────────
if (run(3)) {
  const priya = await as("priya", PHONE);
  await priya.goto(`/my/cases/${facts.caseId}`);
  await priya.getByTestId("next-action").waitFor();
  await sleep(1500);
  const s = await scene(priya, join(OUT, "03-tracking"), "tracking");
  await sleep(2500);
  await s.focus("status", priya.getByTestId("next-action"), 40);
  await sleep(3500);
  await scrollTo(priya, priya.getByText("What you reported"), 90);
  await sleep(3500);
  await s.stop();
  await priya.context().close();
}

// ───────────────────────── 4. The manager: the command center, the case, the offer ─────────────────────────
if (run(4)) {
  const manager = await as("morgan", DESKTOP);
  await manager.goto("/ops");
  await manager.getByRole("heading", { name: "Your move" }).waitFor();
  await sleep(1500);
  const s = await scene(manager, join(OUT, "04-manager"), "manager");
  await sleep(3500);
  const row = manager.locator(`a[href="/ops/cases/${facts.caseId}"]`).first();
  await s.focus("row", row, 16);
  await sleep(4200);
  await glide(manager, row);
  await manager.getByTestId("next-action").waitFor();
  await sleep(2500);
  await s.focus("words", manager.getByText(/^What Priya reported/).locator("xpath=ancestor::section[1]"), 20);
  await sleep(4500);
  await s.focus("reading", manager.getByText("How Relay understood it").locator("xpath=ancestor::section[1]"), 20);
  await sleep(4500);
  const rec = manager.getByRole("heading", { name: /Relay's recommendation/ }).locator("xpath=ancestor::section[1]");
  await show(manager, s, "recommendation", rec, 4500, 140);
  await scrollTo(manager, manager.getByRole("heading", { name: "Assign a vendor" }), 120);
  await sleep(1200);
  const panel = manager.getByRole("heading", { name: "Assign a vendor" }).locator("xpath=ancestor::section[1]");
  await s.focus("assign", panel, 16);
  await sleep(4000);
  const suggested = await manager.getByTestId("ai-suggestion").first().isVisible().catch(() => false);
  facts.acceptedSuggestion = suggested;
  if (!suggested) await glide(manager, manager.getByText("Harbour Plumbing & Drain", { exact: true }).first());
  facts.vendorName = suggested ? (await manager.getByTestId("ai-suggestion").first().innerText()).match(/Relay suggests (.+)/)?.[1]?.trim() : "Harbour Plumbing & Drain";
  save();
  await glide(manager, manager.getByRole("button", { name: "Send the job offer" }));
  await manager.getByRole("heading", { name: "Offer sent" }).waitFor({ timeout: 30_000 });
  await sleep(1500);
  await s.focus("sent", manager.getByRole("heading", { name: "Offer sent" }).locator("xpath=ancestor::section[1]"), 16);
  await sleep(3800);
  await s.stop();
  await manager.context().close();
}

const CONTRACTOR = () => (/Northside/.test(facts.vendorName ?? "") ? "sam" : "jo");

// ───────────────────────── 5. The contractor accepts and proposes times ─────────────────────────
if (run(5)) {
  const contractor = await as(CONTRACTOR(), PHONE);
  await contractor.goto("/jobs");
  await contractor.locator(`a[href="/jobs/${facts.caseId}"]`).waitFor({ timeout: 30_000 });
  await sleep(1200);
  const s = await scene(contractor, join(OUT, "05-accept"), "accept");
  await sleep(2500);
  await glide(contractor, contractor.locator(`a[href="/jobs/${facts.caseId}"]`));
  await contractor.getByRole("heading", { name: "New job offer" }).waitFor();
  await sleep(2500);
  await scrollTo(contractor, contractor.getByRole("heading", { name: "New job offer" }), 70);
  await sleep(1200);
  await type(contractor, contractor.getByLabel("Estimate (CAD, all in)"), "280", 110);
  await type(contractor, contractor.getByLabel("What it covers"), "Replace the shower arm and reseal the head, parts and labour", 22);
  await sleep(500);
  await scrollTo(contractor, contractor.getByRole("button", { name: "Add another time" }), 360);
  await glide(contractor, contractor.getByRole("button", { name: "Add another time" }));
  await sleep(700);
  const day2 = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10);
  await contractor.getByLabel("Visit 2 date").fill(day2);
  await sleep(1500);
  await s.focus("times", contractor.getByRole("group", { name: "When can you come?" }));
  await sleep(3000);
  await glide(contractor, contractor.getByRole("button", { name: "Accept the job" }));
  await contractor.getByText(/waiting for the manager's approval/i).first().waitFor({ timeout: 30_000 });
  await sleep(1500);
  await s.focus("accepted", contractor.getByText(/waiting for the manager's approval/i).first());
  await sleep(3500);
  await s.stop();
  await contractor.context().close();
}

// ───────────────────────── 6. The manager approves the estimate ─────────────────────────
if (run(6)) {
  const manager = await as("morgan", DESKTOP);
  await manager.goto(`/ops/cases/${facts.caseId}`);
  await manager.getByRole("heading", { name: "Approve the estimate" }).waitFor({ timeout: 60_000 });
  await sleep(1500);
  const s = await scene(manager, join(OUT, "06-approve"), "approve");
  await sleep(2000);
  const panel = manager.getByRole("heading", { name: "Approve the estimate" }).locator("xpath=ancestor::section[1]");
  await s.focus("estimate", panel, 16);
  await sleep(4500);
  const cap = panel.getByLabel("Approve up to (CAD)");
  await glide(manager, cap);
  await cap.fill("");
  await cap.pressSequentially("310", { delay: 120 });
  await sleep(900);
  await glide(manager, panel.getByRole("button", { name: /^Approve/ }));
  await manager.getByRole("heading", { name: "Approve the estimate" }).waitFor({ state: "hidden", timeout: 30_000 });
  await sleep(1800);
  await s.focus("authorized", manager.getByTestId("next-action"));
  await sleep(3500);
  await s.stop();
  await manager.context().close();
}

// ───────────────────────── 7. The resident picks a time ─────────────────────────
if (run(7)) {
  const priya = await as("priya", PHONE);
  await priya.goto(`/my/cases/${facts.caseId}`);
  await priya.getByRole("heading", { name: "Choose a visit time" }).waitFor({ timeout: 60_000 });
  await sleep(1200);
  const s = await scene(priya, join(OUT, "07-time"), "time");
  await sleep(2000);
  await show(priya, s, "times", priya.getByRole("heading", { name: "Choose a visit time" }).locator("xpath=ancestor::section[1]"), 3500, 80);
  await glide(priya, priya.getByRole("button", { name: /Choose$/ }).first());
  await priya.getByText(/Visit confirmed/).first().waitFor({ timeout: 30_000 });
  await sleep(1500);
  await s.focus("confirmed", priya.getByText(/Visit confirmed/).first());
  await sleep(3500);
  await s.stop();
  await priya.context().close();
}

// ───────────────────────── 8. The contractor does the work ─────────────────────────
if (run(8)) {
  const contractor = await as(CONTRACTOR(), PHONE);
  await contractor.goto(`/jobs/${facts.caseId}`);
  await contractor.getByRole("button", { name: "Start work" }).waitFor({ timeout: 60_000 });
  await sleep(1200);
  const s = await scene(contractor, join(OUT, "08-work"), "work");
  await sleep(2000);
  await glide(contractor, contractor.getByRole("button", { name: "Start work" }));
  await contractor.getByRole("heading", { name: "Work in progress" }).waitFor();
  await sleep(1500);
  await type(contractor, contractor.getByLabel("What did you do?"), "Replaced the shower arm and resealed the head. Ran the shower for 10 minutes: no leaks.", 18);
  await sleep(600);
  await glide(contractor, contractor.getByRole("button", { name: "Mark work complete" }));
  await contractor.getByText("Waiting for the resident to confirm the fix.").waitFor({ timeout: 30_000 });
  await sleep(1500);
  await s.focus("done", contractor.getByText("Waiting for the resident to confirm the fix."));
  await sleep(3500);
  await s.stop();
  await contractor.context().close();
}

// ───────────────────────── 9. The resident confirms the fix ─────────────────────────
if (run(9)) {
  const priya = await as("priya", PHONE);
  await priya.goto(`/my/cases/${facts.caseId}`);
  await priya.getByRole("heading", { name: "Is it fixed?" }).waitFor({ timeout: 60_000 });
  await sleep(1200);
  const s = await scene(priya, join(OUT, "09-confirm"), "confirm");
  await sleep(2000);
  await s.focus("ask", priya.getByRole("heading", { name: "Is it fixed?" }).locator("xpath=ancestor::section[1]"));
  await sleep(4000);
  await glide(priya, priya.getByRole("button", { name: "Yes, resolved" }));
  await priya.getByTestId("next-action").getByText(/Resolved/).first().waitFor({ timeout: 30_000 });
  await sleep(1200);
  await s.focus("resolved", priya.getByTestId("next-action"));
  await sleep(3500);
  await s.stop();
  await priya.context().close();
}

// ───────────────────────── 10. The record ─────────────────────────
if (run(10)) {
  const manager = await as("morgan", DESKTOP);
  await manager.goto(`/ops/cases/${facts.caseId}`);
  await manager.getByTestId("timeline").waitFor();
  await sleep(1500);
  const s = await scene(manager, join(OUT, "10-record"), "record");
  await sleep(3000);
  await s.focus("resolved", manager.getByTestId("next-action"), 16);
  await sleep(3500);
  await scrollTo(manager, manager.getByRole("heading", { name: "History" }), 90);
  await sleep(1500);
  await s.focus("history", manager.getByTestId("timeline"), 20);
  await sleep(5000);
  await manager.evaluate(() => window.scrollBy({ top: 420, behavior: "smooth" }));
  await sleep(5000);
  await s.stop();
  const c = await api("morgan", "getCase", { caseId: facts.caseId });
  facts.final = { status: c.status, resolution: c.resolution, events: c.events.length, vendor: c.assignment?.vendorName ?? null, estimateCents: c.assignment?.estimateCents ?? null };
  save();
  await manager.context().close();
}

await browser.close();
log("done", JSON.stringify(facts.final ?? {}));
await waitFor(async () => true, 1, "");
