// When Relay's safety rules see no hazard, the coordinator can only suggest escalating, and the suggestion must make
// sense to a manager. Pure function, no server. Run from app/: npx tsx --test tests/unit/escalation-reason.test.ts
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { escalationReasonProblem } from "../../src/server/agent/coordinatorPolicy";

describe("the coordinator's reason for suggesting an escalation", () => {
  test("the reason qwen2.5:3b gave on RLY-1485 (a detached showerhead) is refused: it says there is no danger", () => {
    const reason = "There is no danger to people or the building here. The triage already identified this as a plumbing issue and it is urgent.";
    assert.equal(escalationReasonProblem(reason), "your reason says there is no danger");
  });

  test("other ways of saying it is not dangerous are refused", () => {
    for (const r of [
      "This is not an emergency but the resident is upset.",
      "No immediate risk, but the tenant wants it fixed today.",
      "The leak is contained and the unit is safe.",
      "Nothing hazardous was reported; it is a slow drip.",
    ]) assert.equal(escalationReasonProblem(r), "your reason says there is no danger", r);
  });

  test("a reason that names no danger at all is refused (urgent is not dangerous)", () => {
    for (const r of ["The case is urgent and the resident wants it fixed today.", "A plumber is needed as soon as possible.", "The resident called twice."]) {
      assert.equal(escalationReasonProblem(r), "your reason does not name a danger to people or the building", r);
    }
  });

  test("a reason that names a danger stands, so the manager still sees it", () => {
    for (const r of [
      "Water is pooling next to the power bar under the desk.",
      "The resident smells gas near the stove.",
      "Smoke is coming from the dryer vent.",
      "An elderly resident has had no heat overnight in freezing weather.",
      "Water is coming through the ceiling of the unit below and could damage it.",
      "Sparks came from the outlet when the kettle was plugged in.",
    ]) assert.equal(escalationReasonProblem(r), null, r);
  });
});
