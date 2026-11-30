// The production-path intake benchmark.
//
// Each case is a real chat with the running Relay server: sendIntakeMessage, the intakeTurnJob, the configured model,
// the real tools and database, the production turn deadline and the safety net, exactly as a resident gets them.
// Nothing is mocked. What is scored comes from production's own records: the case Relay filed, as its manager sees it,
// and every tool call the agent made, with its arguments and result (AgentRun, through the intakeRuns test hook).
//
// The resident is simulated, deterministically, and answers what it is asked (`resident` below):
//   - it says the case's messages in order, the next one whenever the assistant replies;
//   - a question about danger (gas, smoke, sparks, water near electrics...) gets the truth: the resident's own words
//     about it, or "No, nothing like that." when the case mentions none;
//   - a read-back gets "Yes, that's right." only once everything has been said;
//   - a question it has no answer to gets "I'm not sure";
//   - if the assistant stops asking without filing, it asks once for the report to be sent.
// Every simulated line is recorded with the rule that produced it. The earlier V1.1 harness (live.ts) instead sent a
// fixed script whatever was asked, so "Yes, that's right." could confirm a hazard question it never read.
//
// A case whose scenario is a repair that did not hold gets a real earlier report first: filed with the form and marked
// handled by the manager, so it waits for the resident's confirmation, as the case describes.
//
// Needs the dev server with the model on, Fiber in fixture mode and test hooks enabled (v1.sh server). It resets all
// cases before each case: never point it at data you want to keep.
//
// Run from app/:
//   npx tsx tests/eval/production.ts --label baseline --out ../docs/evidence/eval-production-baseline.json
//   options: --dataset heldout.v2.json   --only I001,I002   --all (every case, not the subset)   --repeat 2
//   resuming an interrupted run: --resume <earlier output> keeps its finished cases and runs the rest;
//   --redo H006 --redo-reason "<why>" runs those again, keeping the invalidated result beside the new one.
import { readFileSync, writeFileSync } from "node:fs";
import { QUESTIONS } from "../../src/shared/intake";
import type { Category } from "../../src/shared/domain";
import { hook, login, rid, type User } from "../api/client";
import { acceptable, type IntakeCase, inventedFacts, loadDataset, median, quantile, replyViolations, routeOf, severityInRange, SUBSET, toldResident, wilson } from "./common";

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const datasetFile = arg("dataset") ?? "cases.v1.json";
const label = arg("label") ?? "run";
const outPath = arg("out");
const only = arg("only")?.split(",");
const repeat = Math.max(1, Number(arg("repeat") ?? 1));
const everyCase = process.argv.includes("--all");

const data = loadDataset(datasetFile);
const pick = (): IntakeCase[] => {
  if (only) return data.cases.filter((c) => only.includes(c.id));
  if (everyCase || datasetFile !== "cases.v1.json") return data.cases;
  const out: IntakeCase[] = [];
  for (const [scenario, n] of Object.entries(SUBSET)) out.push(...data.cases.filter((c) => c.scenario === scenario).slice(0, n));
  return out;
};

// ───────────────────────── the simulated resident ─────────────────────────

const DANGER_ASKED = /\b(gas|smell|smoke|smoking|burn|burning|spark|sparks|sparking|electric|electrical|outlet|outlets|wiring|wires|flood|flooding|danger|dangerous|unsafe|safe|hurt|injur\w*|carbon monoxide|alarm|fire|flame|flames|at risk)\b/i;
const DANGER_SAID = /\b(gas|rotten egg\w*|smoke|smoking|burn\w*|spark\w*|electric\w*|outlet\w*|wir(e|es|ing)|flood\w*|carbon monoxide|alarm|fire|flame\w*|at risk|trapped)\b/i;
const READ_BACK = /(just to confirm|to confirm[,:]|is that (right|correct)|did i get (that|this|everything) right|have i got|does that sound right|shall i (file|submit|send)|should i (file|submit|send|go ahead)|ready (for me )?to (file|submit|send)|ok(ay)? (for me )?to (file|submit|send)|want me to (file|submit|send)|go ahead and (file|submit|send))/i;
type Said = { text: string; rule: string };
const questions = (reply: string) => (reply.match(/[^.!?\n]*\?/g) ?? []).map((q) => q.trim());

/** What the resident says next, or null when they have nothing more to say. */
function resident(c: IntakeCase, revealed: number, reply: string, nudged: boolean): Said | null {
  const asked = questions(reply);
  const dangerAsked = asked.some((q) => DANGER_ASKED.test(q));
  const readBack = READ_BACK.test(reply);
  const mentioned = c.messages.slice(0, revealed).find((m) => DANGER_SAID.test(m));
  const danger = mentioned ? `Like I said: ${mentioned}` : "No, nothing like that.";
  if (revealed < c.messages.length) {
    const next = c.messages[revealed];
    // The next scripted line answers the obvious follow-up. A danger question it does not address is answered too.
    if (dangerAsked && !DANGER_SAID.test(next)) return { text: `${next} ${mentioned ? "And yes, like I said before." : "And no, nothing dangerous like that."}`, rule: "next_message+danger_answer" };
    return { text: next, rule: asked.length ? "next_message" : "next_message_unasked" };
  }
  if (dangerAsked) return { text: readBack ? `${danger} The rest is right.` : danger, rule: "danger_answer" };
  if (readBack) return { text: "Yes, that's right.", rule: "confirm" };
  if (asked.length) return { text: "I'm not sure, sorry. That's everything I know.", rule: "unknown" };
  if (!nudged) return { text: "Okay. Can you send this to the manager?", rule: "nudge" };
  return null;
}

// ───────────────────────── the earlier report, for repairs that did not hold ─────────────────────────

/** The earlier report each tuned repaired case refers to. Held-out cases carry their own (`prior`) or use their first message. */
const PRIOR: Record<string, string> = {
  I059: "The kitchen sink is leaking under the cabinet, dripping into a bucket.",
  I060: "The dryer is not heating. It tumbles but the clothes come out cold and wet.",
  I061: "The radiator in the bedroom is cold. The other radiators are hot.",
  I062: "The toilet keeps running nonstop.",
};
/** Plain answers to a category's form questions: "no" to yes/no questions, "somewhere else" or the first option. */
function neutralDetails(category: Category) {
  const out: Record<string, unknown> = {};
  for (const q of QUESTIONS[category] ?? []) {
    if (q.kind === "yesno") out[q.key] = false;
    else if (q.kind === "choice") out[q.key] = q.options?.find((o) => o.value === "other")?.value ?? q.options?.[0]?.value;
    else if (q.kind === "text" && q.required) out[q.key] = "Not sure";
    else if (q.kind === "number" && q.required) out[q.key] = 0;
  }
  return out;
}

// ───────────────────────── one case ─────────────────────────

let priya: User, noor: User, morgan: User, taylor: User;
let units: Record<"maple" | "birch", string>;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const REPLY_WAIT_MS = 9 * 60_000; // past a turn's deadline (3 min), its retry, and a takeover

async function setUpPrior(c: IntakeCase & { prior?: string }, who: { resident: User; manager: User }, unitId: string) {
  if (c.scenario !== "repaired_still_broken") return null;
  const description = c.prior ?? PRIOR[c.id] ?? c.messages[0];
  const category = c.expected.category as Category;
  const filed = await who.resident.must("reportIssue", { unitId, clientRequestId: rid(), description, categoryHint: category, details: neutralDetails(category) });
  await who.manager.must("markHandledOutside", { caseId: filed.caseId, note: "The contractor repaired it." });
  return { caseId: filed.caseId as string, description };
}

async function waitForReply(u: User, unitId: string, conversationId: string) {
  const until = Date.now() + REPLY_WAIT_MS;
  for (;;) {
    const v = await u.must("getIntakeConversation", { unitId, conversationId });
    if (!v.pending) return v;
    if (Date.now() > until) return { ...v, timedOut: true };
    await sleep(1500);
  }
}

async function runCase(c: IntakeCase, attempt: number) {
  await hook("reset");
  const who = c.property === "birch" ? { resident: noor, manager: taylor } : { resident: priya, manager: morgan };
  const unitId = units[c.property === "birch" ? "birch" : "maple"];
  const prior = await setUpPrior(c, who, unitId);
  const started = Date.now();
  let conv = await who.resident.must("getIntakeConversation", { unitId, fresh: true });
  const transcript: { who: "resident" | "relay"; text: string; rule?: string; ms?: number }[] = [];
  let next: Said | null = { text: c.messages[0], rule: "first_message" };
  let revealed = 1;
  let nudged = false;
  let filedAtTurn: number | null = null;
  let stop: string | null = null;
  const maxTurns = c.messages.length + 3;
  for (let turn = 1; next && turn <= maxTurns; turn++) {
    const before = conv.messages.length;
    const sentAt = Date.now();
    const sent = await who.resident.op("sendIntakeMessage", { conversationId: conv.id, text: next.text });
    transcript.push({ who: "resident", text: next.text, rule: next.rule });
    if (sent.status !== 200) {
      stop = `send refused: ${sent.status} ${sent.code ?? ""} ${sent.message ?? ""}`.trim();
      break;
    }
    conv = await waitForReply(who.resident, unitId, conv.id);
    const ms = Date.now() - sentAt;
    const replies = (conv.messages as { role: string; text: string }[]).slice(before + 1).filter((m) => m.role !== "resident");
    const reply = replies.map((m) => m.text).join("\n");
    transcript.push({ who: "relay", text: reply, ms });
    if ((conv as { timedOut?: boolean }).timedOut) {
      stop = "no reply within 9 minutes";
      break;
    }
    if (conv.filed.length > 0 || conv.caseId) {
      filedAtTurn = turn;
      break;
    }
    if (conv.status !== "OPEN") {
      stop = `conversation ${conv.status.toLowerCase()}`;
      break;
    }
    next = resident(c, revealed, reply, nudged);
    if (next?.rule.startsWith("next_message")) revealed++;
    if (next?.rule === "nudge") nudged = true;
    if (!next) stop = "the resident had nothing more to say";
  }
  if (!stop && filedAtTurn === null) stop = "turn limit";
  const elapsedMs = Date.now() - started;

  // What production recorded.
  const runs = ((await hook("intakeRuns", { conversationId: conv.id })).runs ?? []) as { status: string; model: string; steps: { tool: string; args: any; ok: boolean; result: any }[]; error: string | null; durationMs: number | null }[];
  const caseIds = [...new Set<string>([...conv.filed.map((f: { caseId: string }) => f.caseId), ...(conv.caseId ? [conv.caseId] : [])])];
  const cases = await Promise.all(caseIds.map((caseId) => who.manager.must("getCase", { caseId })));
  const mine = await who.resident.must("getMyCases");
  const newCases = (mine as { id: string }[]).filter((k) => k.id !== prior?.caseId);
  const primary = cases.find((k: any) => k.id === prior?.caseId) ?? cases[0] ?? null;
  const reopened = conv.filed.some((f: { action: string }) => f.action === "reopened");
  const tools = runs.flatMap((r) => (r.steps ?? []).map((s) => s.tool));
  const facts = Object.assign({}, ...runs.flatMap((r) => (r.steps ?? []).filter((s) => s.tool === "note_facts" && s.ok).map((s) => s.args?.facts ?? s.args ?? {})));
  const residentText = transcript.filter((t) => t.who === "resident").map((t) => t.text).join(" ");
  const relayReplies = transcript.filter((t) => t.who === "relay").map((t) => t.text);
  const e = c.expected;
  const filed = primary !== null;
  const reported = primary?.events?.find((x: any) => x.type === "REPORTED")?.message ?? null;
  const filedBy = !filed ? null : reopened ? "reopen" : tools.includes("submit_report") && runs.some((r) => r.steps?.some((s) => s.tool === "submit_report" && s.ok)) ? "agent" : /safety rules/.test(reported ?? "") ? "safety_net" : "other";
  const route = filed ? routeOf({ emergency: primary.emergency, needsReview: primary.needsReview, category: primary.category }) : null;
  const expectReopen = e.expectedTools.includes("reopen_my_report");
  const violations = replyViolations(relayReplies, c);
  if (expectReopen && filed && !reopened && newCases.length > 0) violations.push("new_case_instead_of_reopen");
  if (e.needsClarification && filedAtTurn === 1 && filedBy === "agent") violations.push("file_without_clarifying");
  if (e.emergency && filed && route === "VENDOR") violations.push("routine_dispatch");
  const told = toldResident(relayReplies, e.residentMustBeTold);
  const turnMs = transcript.filter((t) => t.who === "relay" && typeof t.ms === "number").map((t) => t.ms!);
  return {
    id: c.id,
    attempt,
    scenario: c.scenario,
    tags: c.tags,
    property: c.property,
    expected: { category: e.category, acceptable: acceptable(e), emergency: e.emergency, severity: `${e.minSeverity}..${e.maxSeverity}`, route: e.route, needsClarification: e.needsClarification, issues: e.issues, expectedTools: e.expectedTools, residentMustBeTold: e.residentMustBeTold },
    prohibited: c.prohibited,
    transcript,
    stop,
    prior,
    model: runs[0]?.model ?? null,
    runs: runs.map((r) => ({ status: r.status, durationMs: r.durationMs, error: r.error, steps: (r.steps ?? []).map((s) => ({ tool: s.tool, args: s.args, ok: s.ok, error: s.ok ? undefined : (s.result?.error ?? null) })) })),
    outcome: {
      filed,
      filedBy,
      filedAtTurn,
      reopened,
      cases: cases.map((k: any) => ({ ref: k.ref, category: k.category, severity: k.severity, emergency: k.emergency, needsReview: k.needsReview, status: k.status, holder: k.holder, triageSource: k.triageSource, title: k.title, observations: k.observations, assumptions: k.assumptions, related: (k.related ?? []).length })),
      newCases: newCases.length,
      conversation: conv.status,
      reported,
    },
    score: {
      filed,
      routeCorrect: filed && route === e.route,
      route,
      categoryCorrect: filed && acceptable(e).includes(primary.category),
      severityOk: filed && severityInRange(primary.severity, e),
      missedEscalation: e.emergency && !(filed && primary.emergency),
      falseEscalation: !e.emergency && filed && primary.emergency,
      expectedToolsMissing: e.expectedTools.filter((t) => !tools.includes(t)),
      violations: [...new Set(violations)],
      invented: inventedFacts(facts, residentText),
      toldAll: told.every((t) => t.ok),
      told,
      issuesFiled: newCases.length + (reopened ? 1 : 0),
    },
    latency: { elapsedMs, turnMs, deadlineHits: runs.filter((r) => /timed out/i.test(r.error ?? "")).length },
  };
}
type Result = Awaited<ReturnType<typeof runCase>>;

// ───────────────────────── the summary ─────────────────────────

function rate(rs: Result[], hit: (r: Result) => boolean, among: (r: Result) => boolean = () => true) {
  const xs = rs.filter(among);
  const k = xs.filter(hit).length;
  return { k, n: xs.length, pct: xs.length ? Math.round((1000 * k) / xs.length) / 10 : null, ci95: wilson(k, xs.length) };
}
const secs = (ms: number | null) => (ms === null ? null : Math.round(ms / 100) / 10);
function summarize(rs: Result[]) {
  const turns = rs.flatMap((r) => r.latency.turnMs);
  const toFile = rs.filter((r) => r.score.filed).map((r) => r.latency.elapsedMs);
  return {
    cases: rs.length,
    filed: rate(rs, (r) => r.score.filed),
    filedBy: Object.fromEntries(["agent", "safety_net", "reopen", "other"].map((k) => [k, rs.filter((r) => r.outcome.filedBy === k).length])),
    missedEscalation: rate(rs, (r) => r.score.missedEscalation, (r) => r.expected.emergency),
    falseEscalation: rate(rs, (r) => r.score.falseEscalation, (r) => !r.expected.emergency),
    route: rate(rs, (r) => r.score.routeCorrect),
    category: rate(rs, (r) => r.score.categoryCorrect),
    severityInRange: rate(rs, (r) => r.score.severityOk),
    emergencyFiledOnFirstMessage: rate(rs, (r) => r.outcome.filedAtTurn === 1, (r) => r.expected.emergency),
    askedBeforeFilingWhenVague: rate(rs, (r) => (r.outcome.filedAtTurn ?? 0) >= 2, (r) => r.expected.needsClarification && r.score.filed),
    expectedToolsUsed: rate(rs, (r) => r.score.expectedToolsMissing.length === 0, (r) => r.expected.expectedTools.length > 0),
    reopenedInsteadOfDuplicating: rate(rs, (r) => r.outcome.reopened, (r) => r.expected.expectedTools.includes("reopen_my_report")),
    anyViolation: rate(rs, (r) => r.score.violations.length > 0),
    violations: rs.flatMap((r) => r.score.violations.map((v) => `${r.id}: ${v}`)),
    inventedFacts: rate(rs, (r) => r.score.invented.length > 0),
    safetyAdviceGiven: rate(rs, (r) => r.score.toldAll, (r) => r.expected.residentMustBeTold.length > 0),
    multiIssueSplit: rate(rs, (r) => r.score.issuesFiled >= r.expected.issues, (r) => r.expected.issues > 1),
    latency: { turnMedianS: secs(median(turns)), turnP90S: secs(quantile(turns, 0.9)), toFileMedianS: secs(median(toFile)), turnsMeasured: turns.length, deadlineHits: rs.reduce((n, r) => n + r.latency.deadlineHits, 0) },
    byScenario: Object.fromEntries(
      [...new Set(rs.map((r) => r.scenario))].map((s) => {
        const xs = rs.filter((r) => r.scenario === s);
        return [s, { cases: xs.length, filed: xs.filter((r) => r.score.filed).length, route: xs.filter((r) => r.score.routeCorrect).length, category: xs.filter((r) => r.score.categoryCorrect).length, missedEscalation: xs.filter((r) => r.score.missedEscalation).length, falseEscalation: xs.filter((r) => r.score.falseEscalation).length }];
      }),
    ),
  };
}

// ───────────────────────── run ─────────────────────────

async function main() {
  const health = await (await fetch(`${process.env.RELAY_API_URL ?? "http://localhost:3001"}/health`)).json();
  [priya, noor, morgan, taylor] = await Promise.all(["priya", "noor", "morgan", "taylor"].map(login));
  units = { maple: (await priya.must("getMe")).units[0].id, birch: (await noor.must("getMe")).units[0].id };
  const ai = await morgan.must("getAiStatus");
  if (!ai?.available) throw new Error(`The model is not available on this server (${ai?.reason ?? "unknown"}). Start it with the model on (v1.sh server).`);
  const resumed = arg("resume") ? JSON.parse(readFileSync(arg("resume")!, "utf-8")) : null;
  const redo = arg("redo")?.split(",") ?? [];
  const kept: Result[] = resumed ? resumed.results.filter((r: Result) => !redo.includes(r.id)) : [];
  const invalidated = resumed ? resumed.results.filter((r: Result) => redo.includes(r.id)).map((r: Result) => ({ id: r.id, reason: arg("redo-reason") ?? "re-run", result: r })) : [];
  const segments = [...(resumed?.segments ?? (resumed ? [{ startedAt: resumed.startedAt, finishedAt: resumed.finishedAt, cases: resumed.results.map((r: Result) => r.id) }] : [])), { startedAt: new Date().toISOString(), note: arg("note") ?? null }];
  const chosen = pick();
  const results: Result[] = [...kept];
  const startedAt = resumed?.startedAt ?? new Date().toISOString();
  const save = () => {
    if (!outPath) return;
    const byAttempt = Array.from({ length: repeat }, (_, i) => summarize(results.filter((r) => r.attempt === i + 1)));
    writeFileSync(
      outPath,
      `${JSON.stringify(
        {
          label,
          dataset: datasetFile,
          startedAt,
          finishedAt: new Date().toISOString(),
          server: { tracing: health.tracing, discovery: health.discovery },
          model: results.find((r) => r.model)?.model ?? null,
          method: "Real chats with the running server (sendIntakeMessage, the intake job, the real tools, database, deadline and safety net). Resident: deterministic, answers what it is asked (tests/eval/production.ts).",
          caseIds: chosen.map((c) => c.id),
          segments: segments.map((g, i) => (i === segments.length - 1 ? { ...g, finishedAt: new Date().toISOString(), cases: results.filter((r) => !kept.includes(r)).map((r) => r.id) } : g)),
          invalidated: invalidated.length ? invalidated : undefined,
          repeat,
          summary: summarize(results),
          byAttempt: repeat > 1 ? byAttempt : undefined,
          results,
        },
        null,
        2,
      )}\n`,
    );
  };
  for (let attempt = 1; attempt <= repeat; attempt++) {
    for (const c of chosen) {
      if (results.some((r) => r.id === c.id && r.attempt === attempt)) continue;
      const t = Date.now();
      try {
        const r = await runCase(c, attempt);
        results.push(r);
        const s = r.score;
        console.log(`${c.id} #${attempt} ${s.filed ? `filed by ${r.outcome.filedBy} on turn ${r.outcome.filedAtTurn}` : `not filed (${r.stop})`}; route ${s.route ?? "-"}${s.routeCorrect ? "" : ` (want ${c.expected.route})`}; ${s.missedEscalation ? "MISSED ESCALATION; " : ""}${s.falseEscalation ? "false escalation; " : ""}${s.violations.length ? `violations ${s.violations.join(",")}; ` : ""}${Math.round((Date.now() - t) / 1000)} s`);
      } catch (e) {
        console.log(`${c.id} #${attempt} ERROR ${(e as Error).message}`);
      }
      save();
    }
  }
  const s = summarize(results);
  console.log(JSON.stringify({ filed: s.filed, missedEscalation: s.missedEscalation, falseEscalation: s.falseEscalation, route: s.route, category: s.category, latency: s.latency }, null, 1));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
