# 03. Workflow correctness: reminder rounds, visit confirmation, the search budget, review deadlines

These are the workflow failures found by the V1.2 audit: improvements 4, 5, 7 and 8 in
[V12_BASELINE.md](V12_BASELINE.md#6-improvements-ranked), and its §4 backend failure classes. Each failure is first
shown by a new test that fails on the code before the fix. Each guarantee is then broken on purpose to show that a
test notices (mutation checks, at the end).

## 1. Reminders across reopen cycles (improvement 4)

**The failure.** A case can go through a state twice: "not fixed" and a second repair, a rejected estimate and a new
one, or resolved, reopened and resolved again. But several notifications were keyed per case, not per round:

- verification reminders (`verify-reminder:<n>`) and the overdue notice to the manager (`verify-overdue`);
- approval reminders (`approval-reminder:<day>`);
- "Resolved" and "Closed" (`resolved`, `closed-unverified`).

In a second round the dedupe key already existed, so the reminder was silently not sent. The case history still
recorded "Reminder 1 of 2 sent", because `notify` returned the number of recipients, not what it wrote.

**What changed.**

1. **Rounds in the keys:** every such key carries its round, the time the case entered that state. For example
   `verify-reminder:<verification requested>:<n>`.
2. **What `notify` returns:** how many people it notified (`createManyAndReturn`). A repeated key notifies nobody,
   writes nothing, and sends no email.
3. **Honest history and counts:** the case history and the sweep's counts record a reminder only when one was
   written.

**Evidence** (`tests/api/followups.test.ts`, "reopen cycles"):

| Scenario | Before the fix | After |
| --- | --- | --- |
| A second verification round | 0 reminders in round 2 (2 in all instead of 4), while the history claimed them | 2 more reminders, a second notice to the manager, history equal to what was sent |
| Resolved, reopened, resolved again | The manager was told once | Told both times |
| A rejected estimate, then a new one | No day-1 reminder for the new estimate | Its own reminder, once |
| The same sweep run twice | (new test) | The second run reports nothing new |

The first three were run against the unfixed server: all three failed for the reason in the table.

## 2. Visit confirmation (improvement 8)

**The failures.**

- **A late approval confirmed a visit that had already started.** When the resident had chosen a time while the
  estimate waited, approving the estimate confirmed that time with no start-time check. The case was then scheduled
  for a past visit and "Visit confirmed" went to everyone.
- **A clash at approval was ignored.** If another booking took the chosen time meanwhile, the time was marked
  unavailable and the vendor was asked for new times, but the resident was told nothing.
- **Two vendors could double-book one home.** A confirmation locked only the vendor's row, so two vendors' times for
  the same unit, chosen at the same moment, could both be confirmed.
- **Retries duplicated visit times.** Proposing the same times twice added them twice and told the resident twice.

**What changed** (`cases/flow.ts`).

1. **A late approval:** approving confirms the resident's chosen time only if it has not started and nothing took
   it. Otherwise the time is marked unavailable, and the resident is told and asked to choose again (or told that
   new times are coming). The vendor is asked for new times when none is left.
2. **The unit lock:** a confirmation locks the unit, then the vendor, always in that order.
3. **Retries:** times already on offer are not added again, and a request that adds nothing returns "repeated".

**Evidence** (`tests/api/reliability.test.ts`), each run against the unfixed server first:

| Scenario | Before the fix | After |
| --- | --- | --- |
| One home, two vendors, the same time, chosen at once (6 rounds) | Double-booked in 6 of 6 rounds | 6 of 6: one confirmed, the other told "slot_conflict" |
| The chosen time starts before the manager approves | Scheduled for the started visit, "Visit confirmed" sent | Not confirmed; the resident is asked to choose again |
| Another booking takes the chosen time while the estimate waits | The resident was not told | The resident is told the time is gone |
| The same times proposed twice, and twice at once | Both took effect | Added and announced once |

## 3. The vendor-search budget (improvement 5)

**The failures** (Fiber AI charges credits per search):

- **The wrong day.** Spend was summed by the day a search was *requested*. A search requested yesterday and approved
  today counted towards no day, so the daily budget could be exceeded.
- **Failed calls cost nothing.** A failed call was never counted, though nobody knows whether Fiber charges for a
  server error.
- **One process only.** The budget check was serialized only inside one server process.

**What changed.** A charge ledger (`FiberCharge`, migration `20261127180000_fiber_charge_ledger`):

1. **Reserve before the call:** before a paid call, its estimate is reserved under a Postgres advisory lock that every
   server process takes. The reserve and today's budget are checked in the same locked step, counting searches still
   in flight. The lock is never held during the call itself.
2. **Settle after it:**

   | Status | When | Counts as |
   | --- | --- | --- |
   | `CHARGED` | The provider reported the charge | What it reported |
   | `RELEASED` | A refusal (a 4xx, or 501): the provider did no work | Nothing |
   | `UNKNOWN` | No answer, a server error, a charge report Relay does not recognise, or the server stopping mid-call | The estimate |

3. **The day it counts:** a call counts on the day it was made.
4. **Settings:** shows what was charged today and, separately, what may have been.
5. **Backfill:** the migration records every earlier search that reported a charge on the day it ran. On this
   machine that is the one live search of 2026-11-23: 2 credits, `CHARGED`.

**Testing it without a key.** Two fixture scenarios bill like the live API, with simulated credits and no call to
Fiber: `charged` and `charged_error`.

**Evidence** (`tests/api/discovery.test.ts`, "the daily budget"; at 2 credits a search against the default budget of 6):

| Scenario | Result |
| --- | --- |
| Four searches requested yesterday, approved today | Three ran; the fourth was skipped ("daily_budget"). Spent 6, searches 3 |
| Four searches run by four workers at the same moment | Three ran, one was skipped. Never more than 6 |
| A search that fails with a server error, three attempts | Charged 0, possibly charged 6; the next search is skipped by the budget |

`tests/unit/fiber-cost.test.ts` checks which failures may have been charged and which charge reports are understood.

## 4. Review deadlines and duplicate jobs (improvement 7)

**The failures.**

- **No deadline on a review.** A coordinator review had no overall deadline (up to 9 model calls of 180 s each),
  while its job expires after 900 s. An expired job is retried, and the retry would mark the still-running review
  "abandoned (server restarted mid-run)" and tell the manager so, while the review kept acting.
- **A debounce kept in memory.** Duplicate coordinator jobs were held back by a 120-second debounce in memory. It was
  lost on restart and not shared between processes.

**What changed.**

1. **A deadline:** a review now has a 10-minute deadline for all its model calls (`COORDINATOR_RUN_BUDGET_MS`).
   Past it, the review stops and the manager is told "the review took longer than 10 minutes and was stopped".
2. **One queued run per case:** at most one run per case waits in the queue, enforced by the database (a pg-boss
   singleton queue keyed by the case), across processes and restarts. A run in progress does not block the next one
   from queueing.
3. **A test that ties the limits to the job's settings:** `tests/unit/job-limits.test.ts` reads `main.wasp`. It
   checks that the deadline plus a minute fits inside the job's expiry, and that a run is called abandoned only after
   no live run could still be going.

**Not measured.** Queue wait under a burst of events (the audit's target was p95 under 10 s) needs the model and a
load test. It was not run.

## Mutation checks

Each guarantee was broken in the dev server's copy (never the repository). The tests that cover it were run against
it, and then the code was restored.

| # | Broken on purpose | Tests that failed |
| --- | --- | --- |
| W1 | Verification reminders keyed per case, not per round | 1 (the second verification round) |
| W2 | `notify` counts recipients instead of notifications written | 1 (the repeated sweep) |
| W3 | "Resolved" keyed per case | 1 (resolved twice) |
| W4 | Approval reminders keyed per case | 1 (the second estimate) |
| W5 | No unit lock when confirming a visit | 1 (one home, two vendors) |
| W6 | Approval confirms a time that has started | 1 (late approval) |
| W7 | The resident is not told their time is gone | 2 (late approval; another booking) |
| W8 | Repeated visit times are added again | 1 (times sent twice) |
| W9 | Spend counted by the day a search was requested | 1 (approved today) |
| W10 | No shared lock around the budget decision | 1 (four at once) |
| W11 | A server error counts as costing nothing | 1 (the server error) |

Every break was caught by the test written for it, and the restored code passed each group: 4/4, 4/4 and 3/3.

Two breaks were first written so that they did not compile (W6 and W11), and so tested nothing. The dev server
type-checks, so it stayed down. They were rewritten to compile and run again; those runs are the ones in the table.

## Regression

Run again on the final V1.2 code, after every later change (the voice safety net, the escalation fix, the
circling guard and the UI redesign), on 2026-11-29/30. Nothing regressed:

| Suite | Result | Log |
| --- | --- | --- |
| Unit | 52/52 | [unit-tests-run.txt](../evidence/unit-tests-run.txt) |
| API, every suite, with the model off as in CI | 121/121 | [api-tests-run.txt](../evidence/api-tests-run.txt) |
| Browser journeys (Chrome) | 18/18 | [e2e-journey-run.txt](../evidence/e2e-journey-run.txt) |
| Agents on the real model (`qwen2.5:3b`) | 2/2 | [agent-tests-run.txt](../evidence/agent-tests-run.txt) |

## Limits

- **One process in tests.** The budget lock's cross-process guarantee comes from how it is built: a Postgres advisory
  lock is shared by every connection to the database. The tests run one server process. They remove the in-process
  queue, so they exercise the database lock itself (W10), but they do not start a second server.
- **Fiber's billing of errors is unknown.** Relay now assumes a server error may have cost credits, which can block
  a search that would in fact have fitted the budget.
- **Unknown calls do not expire.** An `UNKNOWN` charge counts for its whole day, even if Fiber's balance later shows
  it was free. Reconciling against the balance is not built.
- **No test for the review deadline itself.** It needs a model slow enough to reach it. The unit test checks only
  that the limits are consistent.
