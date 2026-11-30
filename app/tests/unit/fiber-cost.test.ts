// What a Fiber AI call cost, as the charge ledger records it (vendors/discovery.ts, FiberCharge). Pure functions only.
// Run: npx tsx --test tests/unit/fiber-cost.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { chargeReported, creditsCharged, failedCallMayHaveCharged } from "../../src/server/vendors/fiberCost";

test("a call the provider refused cost nothing; one with no answer or a server error may have been charged", () => {
  for (const status of [400, 401, 402, 403, 404, 409, 413, 422, 429, 501]) assert.equal(failedCallMayHaveCharged({ httpStatus: status }), false, `HTTP ${status} is a refusal`);
  for (const status of [null, 500, 502, 503, 504]) assert.equal(failedCallMayHaveCharged({ httpStatus: status }), true, `${status ?? "no answer"} may have been charged`);
});

test("only a charge report Relay understands is taken at its word; anything else leaves the cost unknown", () => {
  for (const method of ["free", "charged-now", "charged-for-async-process", "credits-refunded"]) assert.equal(chargeReported({ method }), true, method);
  for (const info of [null, undefined, {}, { method: "charged-later" }, { creditsCharged: 2 }, "charged-now"]) assert.equal(chargeReported(info), false, JSON.stringify(info));
  assert.equal(creditsCharged({ method: "charged-now", creditsCharged: 2 }), 2);
  assert.equal(creditsCharged({ method: "free" }), 0);
  assert.equal(creditsCharged({ method: "credits-refunded", creditsRefunded: 2 }), -2);
});
