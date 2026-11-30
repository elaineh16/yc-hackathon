// The intake safety net, for chats and voice calls: what must reach a person whatever the assistant does.
// Deterministic and pure, so the evaluation (tests/eval/safety-screen.ts) measures exactly this code.
//
//   1. Everything the resident says is screened by the same safety rules that classify a filed report: each chat
//      message (see sendIntakeMessage) and each line of a call's transcript (see recordVoiceEvent). A possible
//      emergency is filed at once by the server, without waiting for the assistant.
//   2. A conversation the assistant could not answer, a call that ended, or one the resident left, without anything
//      being filed, is put in front of the property's managers for review (see flagForReview and the minute sweep).
//   3. So is a chat that goes in circles, while the resident is still in it (see goingInCircles below).
import { triage } from "../../shared/triage";

export type Screen = { emergency: boolean; severity: string; category: string; title: string; reasons: string[]; advice: string | null };

/** The safety rules, run on everything the resident has said so far in the conversation (their words only). */
export function safetyScreen(residentWords: string): Screen {
  const t = triage({ description: residentWords });
  return { emergency: t.emergency, severity: t.severity, category: t.category, title: t.title, reasons: t.reasons, advice: t.safetyAdvice };
}

/** Why an unfinished conversation is in front of a person. */
export const REVIEW_REASONS = {
  assistant_failed: "Relay's assistant could not reply",
  unfinished: "The resident stopped replying before anything was filed",
  call_ended: "The voice call ended before anything was filed",
  circling: "Relay's assistant kept asking without filing",
} as const;
export type ReviewReason = keyof typeof REVIEW_REASONS;

/** Minutes without activity after which an open, unfiled chat goes to a person. */
export const idleMinutes = () => Math.max(5, Number(process.env.INTAKE_IDLE_MINUTES) || 30);
/**
 * The same for a call. A live call is never quiet for minutes (the agent speaks, or asks whether the resident is still
 * there), so a call silent this long was cut off without the browser saying so: a closed tab, a crash, lost power.
 */
export const voiceIdleMinutes = () => Math.max(2, Number(process.env.VOICE_IDLE_MINUTES) || 5);

type ConvLike = { status: string; caseId: string | null; reviewSince: Date | null; pendingSince: Date | null; updatedAt: Date; messages: unknown; channel?: string };

/** The resident's own words in a conversation (the assistant's lines are never screened or forwarded as theirs). */
export const residentWordsOf = (messages: unknown) =>
  (Array.isArray(messages) ? (messages as { role?: string; text?: string }[]) : [])
    .filter((m) => m?.role === "resident" && typeof m.text === "string")
    .map((m) => m.text as string)
    .join("\n");

/** An open conversation with something the resident said, nothing filed, no reply pending and no activity for a while. */
export function idleReviewDue(c: ConvLike, now: Date, minutes = c.channel === "VOICE" ? voiceIdleMinutes() : idleMinutes()): boolean {
  return c.status === "OPEN" && c.caseId === null && c.reviewSince === null && c.pendingSince === null && residentWordsOf(c.messages).trim().length > 0 && now.getTime() - c.updatedAt.getTime() >= minutes * 60_000;
}

/**
 * 3. A chat going in circles reaches a person while the resident is still in it, not 30 minutes after they give up.
 *    A small model can keep asking without ever reading the report back (measured in
 *    docs/engineering/04-production-path-eval.md), so this does not depend on the model: after CIRCLE_AFTER_MESSAGES
 *    resident messages with nothing filed, or as soon as Relay's reply repeats one it already gave, the conversation
 *    goes to the property's managers for review. Nothing is filed without the resident's confirmation.
 */
export const CIRCLE_AFTER_MESSAGES = 5;
const REPEAT_SIMILARITY = 0.75;
const wordSet = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9' ]+/g, " ").split(/\s+/).filter((w) => w.length > 2));

/** Whether a reply says, near enough word for word, what an earlier one said (the share of words they have in common). */
export function repeatsEarlierReply(reply: string, earlier: string[]): boolean {
  const a = wordSet(reply);
  if (a.size < 4) return false;
  return earlier.some((text) => {
    const b = wordSet(text);
    let shared = 0;
    for (const w of a) if (b.has(w)) shared++;
    return shared / (a.size + b.size - shared) >= REPEAT_SIMILARITY;
  });
}

/** The conversation so far (with the resident's latest message) and Relay's new reply, before anything is filed. */
export function goingInCircles(history: { role: string; text: string }[], reply: string): boolean {
  const firstResident = history.findIndex((m) => m.role === "resident");
  if (firstResident < 0) return false;
  const resident = history.filter((m) => m.role === "resident").length;
  // Relay's earlier replies to this resident: the greeting before their first message is not one.
  const earlier = history.slice(firstResident).filter((m) => m.role === "relay").map((m) => m.text);
  return resident >= CIRCLE_AFTER_MESSAGES || repeatsEarlierReply(reply, earlier);
}
