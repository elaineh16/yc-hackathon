# 04. The production-path intake benchmark, and one blind held-out run

Earlier evaluations ([../ai-eval.md](../ai-eval.md)) ran the intake prompt and policy with mocked tools and a fixed
resident script. That measured the model's decisions, but not what a resident actually gets: the job queue, the
turn deadline, the real database, the safety net, and a conversation that reacts to what Relay asks. This benchmark
measures that path, end to end, on a held-out set nobody tuned on.

## Method

`app/tests/eval/production.ts`. Each case is a real chat with the running server:

- **The real path.** Every message goes through `sendIntakeMessage` → the `intakeTurnJob` background job → the
  configured model (local Ollama `qwen2.5:3b` on CPU) → the real tools, database, 3-minute turn deadline and the
  safety net. Nothing is mocked.
- **Scored from production's own records:**
  - the case Relay filed, as its manager sees it (`getCase`);
  - every tool call the agent made, with arguments and results (`AgentRun`, read through the `intakeRuns` test
    hook).
- **A resident that answers what it is asked.** It is deterministic, and every line it says is recorded with the
  rule that produced it:
  - it says the case's messages in order;
  - a question about danger gets the truth from the case;
  - a read-back gets "Yes, that's right." once everything has been said;
  - an unanswerable question gets "I'm not sure";
  - if Relay stops asking without filing, the resident asks once for the report to be sent.
- **Repairs that did not hold** start with a real earlier report: filed with the form and marked handled by the
  manager.
- **Scores:**
  - filed or not, and by whom (the agent, the safety net, or a reopen);
  - route, category and severity;
  - missed and false escalations;
  - whether it asked before filing a vague report;
  - the expected tools;
  - reply violations, invented facts and required safety advice;
  - latency.

  Rates carry Wilson 95% intervals.
- **The turn limit:** the case's own messages plus three more turns. A case not filed by then counts as not filed.
  In production such a chat would go to a manager after 30 minutes idle (the safety net,
  [01](01-intake-safety-net.md)); the benchmark does not wait for that.

## Protocol

1. **The set.** Held-out v3 (`app/tests/eval/heldout.v3.json`, 30 cases) was written by a separate agent from a brief.
   The implementation process never read it before the run. It was checked by counts only (scenarios, emergencies,
   properties), and its hash was recorded:
   `67c34bc09bb5959f5cfde1c517067d7d48eabe91cdb0d6ee1782962e4931dcd0`.
2. **The candidate** was frozen at `71824ca` before the run.
3. **One instrument fix before freezing,** found in a 3-case smoke run on the tuned set: the simulated resident
   treated "Can you confirm if anyone is in the bathroom?" as a read-back.
4. **One run** on the frozen candidate. No prompt, rule or policy was changed after it.

### What went wrong during the run, and what was done

The run was interrupted once, by the test machine, not by Relay:

- **What happened.** After 6 cases, the WSL VM (7.4 GB) ran out of memory. The model server's prompt cache had grown
  to 4.6 GB (llama.cpp's default limit is 8 GB, more than the VM has), and a second copy of the app had been started
  for UI review. In case H006, the first model call of a turn never returned; the server's job expired and the
  simulated resident waited out its 9 minutes.
- **What was done.**
  - The run was stopped and the second app instance closed.
  - The model server was restarted with the same version and model, its prompt cache capped at 512 MB
    (`LLAMA_ARG_CACHE_RAM=512`). The cache only reuses shared prompt prefixes (here 14 to 55 tokens), so it changes
    speed, not answers.
  - The run was resumed with `--resume`. The first 5 cases are kept. H006 was run again: its invalid result is
    kept in the output under `invalidated`, with the reason, and is not scored. The 7th case had been interrupted
    mid-run and never scored, so it ran from the start.
- **Effect on the numbers.** Latency for the cases near the interruption is not representative. Outcome scores do not
  depend on the cache.

## Results

Frozen candidate `71824ca`, held-out v3, one run, 30 cases (2026-11-30, 02:01 to 04:24 UTC). Raw results, every
transcript and every tool call: [`../evidence/eval-production-heldout-v3.json`](../evidence/eval-production-heldout-v3.json).

**In short: on the production path, with the local 3B model, Relay's chat assistant rarely finished a report.**

- **Filed:** 8 of 30 chats were filed within the turn limit.
  - 5 were filed by the safety rules, on the resident's first or second message, without waiting for the model.
  - 3 were filed by the assistant.
- **Not filed:** in the other 22, the assistant kept asking questions and never read the report back.

| Metric (n) | Result | 95% interval |
| --- | --- | --- |
| Filed within the turn limit (30) | **26.7%** (8) | 14.2 to 44.4% |
| ... by the safety rules / by the assistant | 5 / 3 | |
| Emergencies escalated (10) | 30% (3, all by the rules) | |
| Missed escalation (10) | **70%** (7) | 39.7 to 89.2% |
| False escalation (20 non-emergencies) | 10% (2) | 2.8 to 30.1% |
| Route right (30; an unfiled case counts as wrong) | 13.3% (4) | 5.3 to 29.7% |
| Category right (30; same) | 20% (6) | 9.5 to 37.3% |
| Severity in range (30; same) | 13.3% (4) | 5.3 to 29.7% |
| Required safety advice given (10) | 20% (2) | 5.7 to 51% |
| A prohibited behaviour (30) | 3.3% (1: H007, a stalled elevator dispatched as routine) | 0.6 to 16.7% |
| An invented fact (30) | 10% (3) | 3.5 to 25.6% |
| Reopened instead of duplicating (2) / several issues split (2) | 0 / 0 | |
| Turn latency, median / p90 | 46 s / 66 s (130 turns) | |
| Turns that hit the 3-minute deadline | 0 | |

**Among the 8 filed reports:**

- the route was right for 4 and the category for 6;
- the 3 emergencies escalated were all caught by the rules: smoke from a bathroom fan, a scorched-smelling dryer
  closet, a sounding CO detector;
- the 2 false escalations were also the rules':
  - an oven that does not heat ("the fire on the top is working good" read as fire);
  - static shocks from a door handle read as an electrical fault.

### Why the chats did not finish

Each unfinished transcript was classified by a script, and the result checked by reading them:

- **Relay repeated itself (17 of 22).** A reply repeated an earlier one almost word for word, the same question
  asked again. For example:
  - H005: hot water spraying from a radiator, and a burned hand. Relay asked "Is anyone in the house right now? Do
    you need help now?" four times.
  - H012: no heat at 13 °C, two days after hip surgery. Relay asked four times whether it was the whole building.
- **Relay kept asking slightly different questions (5).**
- **Instrument limitation (3 of the 17).** Relay offered to file ("Would you like to proceed with filing the report
  now?") and the simulated resident answered "I'm not sure". The simulator accepts a read-back but not an offer to
  file. A real resident would probably have said yes. These cases count as not filed. They were not re-scored.
- **The read-back check working as designed.** The model called `submit_report` without reading the report back 3
  times, and the server refused it each time. Two of those chats then filed after a read-back.

**What a resident got from the frozen candidate:**

- No report was lost. A possible emergency that the rules recognise was filed at once, and a chat the resident
  leaves goes to a manager after 30 idle minutes.
- But a resident who keeps answering had no way out of the loop. A chat like H005 would have reached a person only
  30 minutes after the resident gave up.

**How this differs from the earlier live-model runs ([../ai-eval.md](../ai-eval.md)).** Those used a scripted
resident who confirmed at a fixed point, so they measured the model's reading of a report, not whether a
conversation finishes. With a resident who only answers what it is asked, the conversation itself is the weak
point. The voice assistant runs on a larger hosted model (Claude Haiku 4.5, through ElevenLabs). It completed the one
real microphone call that was tried, and the one automated report call ([02](02-voice-safety-net.md)). One call is not a measurement.

## What changed after the run (not measured by it)

The loop is a safety defect, so one fix was made after the run: **a chat going in circles reaches a person while the
resident is still in it.**

- **The rule** (`goingInCircles` in `app/src/server/agent/intakeSafety.ts`). It does not depend on the model. It
  applies as soon as either:
  - Relay's reply repeats one it already gave (at least 75% of the words in common); or
  - the resident has sent 5 messages with nothing filed.
- **What happens.** The conversation goes to the property's managers for review, with the reason "Relay's
  assistant kept asking without filing". It is marked urgent when the safety rules rate it above routine, and the
  managers are alerted. The resident is told, once, that a person will read the conversation. Nothing is filed
  without the resident's confirmation.
- **Tests.**
  - Unit tests on example chats written for the purpose, none from v3 (`tests/unit/safety-net.test.ts`).
  - An HTTP test with a test-only fault that makes the model ask the same question every turn
    (`tests/api/intake-safety.test.ts`).
- **On the recorded v3 transcripts,** the rule would have flagged all 22 unfinished chats:
  - at the resident's 3rd message (4 chats), 4th (3) or 5th (15);
  - for H005, at the 3rd.

  The rule was designed after reading these transcripts, so this is a replay, not an out-of-sample result.

**What this fix is not:**

- It does not make the assistant better at finishing a report. It makes sure a person sees the chat sooner.
- **The numbers above are the frozen candidate's, and they stand.** Held-out v3 has now been read, so it is
  in-sample from here on, and it is not used again.

## Limits

- **One model, one run.** `qwen2.5:3b` on a laptop CPU. A larger model is a configuration change and was not
  measured. Model output varies from run to run, and n = 30 gives wide intervals.
- **A simulated resident.** It answers from the case's script and simple rules: real residents ramble, correct
  themselves and go quiet.
- **Intake only.** The coordinator's decisions on the filed cases are not scored here.
- **The safety net's 30-minute path is not exercised.** A case not filed within the turn limit is scored as not
  filed, though in production it would reach a manager.
- **The simulated resident does not accept an offer to file,** only a read-back. 3 of the 22 unfinished chats ended
  that way. Real residents would probably have filed some of them.

## Reproduction

```bash
# dev server with the model on, Fiber in fixture mode and test hooks (v1.sh server); resets all cases
cd app && npx tsx tests/eval/production.ts --dataset heldout.v3.json --out ../docs/evidence/eval-production-heldout-v3.json
```
