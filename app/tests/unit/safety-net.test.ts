// The chat intake's safety net (src/server/agent/intakeSafety.ts): what in a chat must reach a person whatever the
// assistant does. Pure logic; the server paths are covered in tests/api/intake-safety.test.ts.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { CIRCLE_AFTER_MESSAGES, goingInCircles, idleReviewDue, repeatsEarlierReply, residentWordsOf, safetyScreen } from "../../src/server/agent/intakeSafety.ts";

describe("the safety screen reads residents' chat words with the filing rules", () => {
  test("possible emergencies are caught from a chat message", () => {
    for (const text of [
      "There's a strong smell of gas in my kitchen.",
      "Water is pouring through the ceiling light in my bathroom and it's sparking.",
      "There is smoke coming out of the outlet behind the fridge.",
    ]) {
      assert.equal(safetyScreen(text).emergency, true, text);
    }
  });
  test("ordinary problems, and hazards the resident rules out, are not", () => {
    for (const text of ["My dishwasher won't drain after the cycle finishes.", "The bathroom fan has become very loud.", "The kitchen tap drips. No gas smell, nothing near the outlets."]) {
      assert.equal(safetyScreen(text).emergency, false, text);
    }
  });
  test("only the resident's own lines are screened and forwarded, never Relay's", () => {
    const messages = [
      { role: "relay", text: "Is there any smell of gas or smoke?" },
      { role: "resident", text: "No, it's just the fan." },
      { role: "relay", text: "Thanks." },
    ];
    assert.equal(residentWordsOf(messages), "No, it's just the fan.");
    assert.equal(safetyScreen(residentWordsOf(messages)).emergency, false, "Relay's question about gas is not the resident's words");
  });
});

describe("an unfinished conversation goes to a person once it is idle", () => {
  const base = { status: "OPEN", caseId: null, reviewSince: null, pendingSince: null, messages: [{ role: "resident", text: "The sink is blocked." }] };
  const now = new Date("2026-11-25T12:00:00Z");
  const ago = (min: number) => new Date(now.getTime() - min * 60_000);
  test("after the idle time, with something the resident said", () => {
    assert.equal(idleReviewDue({ ...base, updatedAt: ago(31) }, now, 30), true);
    assert.equal(idleReviewDue({ ...base, updatedAt: ago(29) }, now, 30), false);
  });
  test("not when filed, already in review, waiting for a reply, or empty", () => {
    assert.equal(idleReviewDue({ ...base, caseId: "c", updatedAt: ago(60) }, now, 30), false);
    assert.equal(idleReviewDue({ ...base, reviewSince: ago(10), updatedAt: ago(60) }, now, 30), false);
    assert.equal(idleReviewDue({ ...base, pendingSince: ago(1), updatedAt: ago(60) }, now, 30), false);
    assert.equal(idleReviewDue({ ...base, messages: [{ role: "relay", text: "Hi, I'm Relay." }], updatedAt: ago(60) }, now, 30), false);
    assert.equal(idleReviewDue({ ...base, status: "ABANDONED", updatedAt: ago(60) }, now, 30), false);
  });
  test("a voice call counts as cut off after minutes of silence, a chat only after the half hour", () => {
    // The defaults (VOICE_IDLE_MINUTES 5, INTAKE_IDLE_MINUTES 30): a live call is never silent that long.
    assert.equal(idleReviewDue({ ...base, channel: "VOICE", updatedAt: ago(6) }, now), true);
    assert.equal(idleReviewDue({ ...base, channel: "VOICE", updatedAt: ago(4) }, now), false);
    assert.equal(idleReviewDue({ ...base, channel: "CHAT", updatedAt: ago(6) }, now), false);
    assert.equal(idleReviewDue({ ...base, updatedAt: ago(31) }, now), true, "a chat by default");
  });
});

describe("a chat going in circles goes to a person", () => {
  const greeting = { role: "relay", text: "Hi Priya, I'm Relay. Tell me what's wrong in your own words, and I'll ask anything else I need." };
  const r = (text: string) => ({ role: "resident", text });
  const a = (text: string) => ({ role: "relay", text });
  test("a reply that repeats an earlier one, near enough word for word", () => {
    const asked = "Is the water still coming out of the pipe under the sink right now, or has it stopped?";
    assert.equal(repeatsEarlierReply("Is the water still coming out of the pipe under the sink, or has it stopped?", [asked]), true);
    assert.equal(repeatsEarlierReply("Thanks. Is anything near the water plugged in, like a power bar or an appliance?", [asked]), false, "a new question is not a repeat");
    assert.equal(repeatsEarlierReply("Okay.", ["Okay."]), false, "too short to judge");
  });
  test("is caught on the turn Relay repeats itself", () => {
    const history = [greeting, r("The pipe under my kitchen sink is leaking."), a("Is the water still coming out of the pipe under the sink right now, or has it stopped?"), r("I don't know.")];
    assert.equal(goingInCircles(history, "Is the water still coming out of the pipe under the sink right now, or has it stopped?"), true);
    assert.equal(goingInCircles(history, "Thanks. Is anything near the water plugged in, like a power bar or an appliance?"), false);
  });
  test("the greeting is not a reply to the resident", () => {
    assert.equal(goingInCircles([greeting, r("My kitchen tap drips.")], greeting.text), false, "nothing to repeat yet");
  });
  test("or once the resident has sent enough messages with nothing filed", () => {
    const history = [greeting];
    for (let i = 1; i <= CIRCLE_AFTER_MESSAGES; i++) history.push(r(`Message number ${i} about the dripping tap.`), a(`Question number ${i}: which tap, and since when ${"?".repeat(i)}`));
    history.pop();
    assert.equal(goingInCircles(history, "A different question about the kitchen tap and the cabinet below it."), true);
    assert.equal(goingInCircles(history.slice(0, -2), "A different question about the kitchen tap and the cabinet below it."), false, "one message fewer, and no repeat");
  });
});
