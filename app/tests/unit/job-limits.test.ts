// The coordinator's time limits against its job's settings in main.wasp. If a review could outlive its job, pg-boss
// would expire and retry the job while the review was still acting, and the retry would report it as interrupted.
// Run: npx tsx --test tests/unit/job-limits.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { COORDINATOR_RUN_BUDGET_MS, COORDINATOR_STALE_MS } from "../../src/server/agent/coordinatorPolicy";

const wasp = readFileSync(new URL("../../main.wasp", import.meta.url), "utf8");
const jobOptions = (name: string) => {
  const block = wasp.match(new RegExp(`job ${name} \\{[\\s\\S]*?\\{=json (\\{[^}]*\\}) json=\\}`));
  assert.ok(block, `${name} has pg-boss options in main.wasp`);
  return JSON.parse(block[1]) as { retryLimit: number; retryDelay: number; expireInSeconds: number };
};

test("a coordinator review ends before its job can expire, and only a run past that is treated as cut off", () => {
  const job = jobOptions("coordinatorJob");
  // One model call can still be in flight when the deadline passes; it is cut short at the deadline (loop.ts), so a
  // minute of margin covers the tool calls and the final writes.
  assert.ok(COORDINATOR_RUN_BUDGET_MS + 60_000 <= job.expireInSeconds * 1000, `budget ${COORDINATOR_RUN_BUDGET_MS / 1000} s, job expiry ${job.expireInSeconds} s`);
  assert.ok(COORDINATOR_STALE_MS >= job.expireInSeconds * 1000, "a run is called abandoned only after no live run could still be going");
  assert.ok(COORDINATOR_STALE_MS > COORDINATOR_RUN_BUDGET_MS);
});
