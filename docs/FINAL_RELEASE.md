# Relay V1.2: final release notes

**Status:** review candidate (not yet approved for release).
**Branch:** `relay-v1` ([PR #10](https://github.com/elaineh16/yc-hackathon/pull/10), not merged into `main`).
**Candidate commit:** `56b9a49` (code, tests, demo tools and docs). Later commits change only this file.
**CI:** green on `56b9a49`, in the [push run](https://github.com/elaineh16/yc-hackathon/actions/runs/46364040171) and the [pull request run](https://github.com/elaineh16/yc-hackathon/actions/runs/46364048554):
type check, unit 52/52, the deterministic safety gate, API 121/121, browser journeys 18/18 (none retried).

Everything below was run against the running application unless it says otherwise. Logs and raw results are in
[evidence/](evidence/).

## What V1.2 adds

- **The case workspace, redesigned:**
  - **Three separate parts:** what the resident said (verbatim, with the channel), how Relay read it (facts said,
    assumed and still unknown), and what Relay proposes.
  - **The next step:** pinned at the top, with a six-step progress line.
  - **History:** grouped, with routine system steps folded in. Model names, tool calls and raw events sit behind
    "Technical details" and on a new **Diagnostics** page under Admin.
- **The command center, simplified:** one summary line, four counts, then "Needs attention now", "Your move" (with
  Relay's suggestion inline) and work in progress. The KPI wall, metrics and AI run lists moved to Diagnostics.
- **The other two roles:**
  - **Residents:** a voice screen built around one large call button.
  - **Contractors:** the same progress line and the same layout as the manager's view.
- **No horizontal overflow at 390, 768, 1024 or 1440 px.** Every screenshot is checked for it.
- **The voice safety net** ([02](engineering/02-voice-safety-net.md)):
  - every line of a call is kept and screened by the safety rules;
  - a call that ends or drops with nothing filed reaches a manager;
  - verified live, including the user's own microphone call.
- **Workflow correctness** ([03](engineering/03-workflow-correctness.md)):
  - reminders in a second approval or verification round;
  - no confirming a visit that has started;
  - no double-booking a home;
  - a charge ledger that keeps vendor-search spend within budget;
  - a deadline on every AI review, with one queued review per case.
- **The coordinator no longer contradicts itself.** An escalation suggestion whose reason denies or names no danger
  is refused (`0784116`). It was found in the user's microphone test.
- **A production-path AI benchmark** and one blind run on held-out v3 ([04](engineering/04-production-path-eval.md)).
  After that run, a model-independent guard was added: **a chat going in circles reaches a person** while the
  resident is still in it.

## Final test results

All on the final code, 2026-11-29/30. The API and browser suites ran against the dev server with test hooks, Fiber in
fixture mode and no model, as in CI.

| Suite | Result | Log |
| --- | --- | --- |
| Type check (`tsc --noEmit`) | clean | |
| Unit (`tests/unit`) | **52/52** | [unit-tests-run.txt](evidence/unit-tests-run.txt) |
| API, all 8 suites (workflow, reliability, discovery, follow-ups, V1.1 rules, security review, chat and voice safety nets) | **121/121** | [api-tests-run.txt](evidence/api-tests-run.txt) |
| Browser journeys (Playwright, Chrome) | **18/18** | [e2e-journey-run.txt](evidence/e2e-journey-run.txt) |
| Agents on the real model (`qwen2.5:3b`, CPU) | **2/2**: the intake agent converses and files through the server, and the coordinator's every proposal passes policy | [agent-tests-run.txt](evidence/agent-tests-run.txt) |
| Deterministic AI evaluation with the safety gate | **passes** | [eval-deterministic.json](evidence/eval-deterministic.json) |
| Screenshots at 1440, 1024, 768 and 390 px | **12/12**: 54 captures, each checked for blank content and horizontal overflow | [screenshots/v1.2/](screenshots/v1.2/) |

**Changes made after the agent tests ran.** These are client changes, plus one read-only field on the case view:

- the recommendation panel shows only checked suggestions;
- a voice report's call transcript is shown;
- the voice screen keeps the newest line in view.

The unit, API, browser and screenshot runs above came after them. The agent tests did not, and these changes do not
touch the agents.

## Verified integrations

| Integration | What was verified | When | Evidence |
| --- | --- | --- | --- |
| **ElevenLabs Agents** (voice), on the user's own workspace, free plan | `elevenlabs-setup.mjs` created the agent (Claude Haiku 4.5, 5-minute cap) and its `submit_report` tool; `--check` passed 11/11. A server-issued WebRTC token came back in 0.4 s. A silent automated call filed nothing. An automated leak report was read back and filed (RLY-1484). **The user's own microphone call** was read back and filed (RLY-1485). | 2026-11-29 | [02](engineering/02-voice-safety-net.md#live-verification-2026-11-29-the-users-own-elevenlabs-workspace), [RLY-1485 export](evidence/voice-mic-test-RLY-1485.json) |
| **Fiber AI** (vendor discovery) | One live search through the manager interface: 20 places, 3 kept, exactly 2 credits charged. Since then fixture mode only: **no credits were spent in V1.2**. | 2026-11-23 | [fiber.md](fiber.md#live-verification), [evidence](evidence/fiber-live-ui-search.json) |
| **Local model**, Ollama `qwen2.5:3b` on CPU | The agent tests on the real model, 2/2. The held-out v3 benchmark, 130 model turns, none over the 3-minute deadline. | 2026-11-30 | [agent-tests-run.txt](evidence/agent-tests-run.txt), [04](engineering/04-production-path-eval.md) |
| **Email** (nodemailer) | Captured by Mailpit locally, in the API suites. Delivery through a real SMTP provider was **not** verified. | every API run | [api-tests-run.txt](evidence/api-tests-run.txt) |
| **TraceRoot** (traces) | The key is set and spans are emitted. Tracing fails open. The TraceRoot dashboard was **not** checked for this release. | | [architecture.md](architecture.md) |

## Benchmark results

**Held-out v3, the production path, one blind run on the frozen candidate `71824ca`** (30 cases, `qwen2.5:3b` on
CPU; [full write-up](engineering/04-production-path-eval.md)):

| Metric (n) | Result | 95% interval |
| --- | --- | --- |
| Chat reports filed within the turn limit (30) | **26.7%** (8: 5 by the safety rules, 3 by the assistant) | 14.2 to 44.4% |
| Emergencies escalated (10) | 30% (3, all by the rules) | |
| False escalation (20) | 10% (2, both by the rules) | 2.8 to 30.1% |
| Route right / category right (30; an unfiled case counts as wrong) | 13.3% / 20% | |
| A prohibited behaviour (30) | 3.3% (1) | 0.6 to 16.7% |
| An invented fact (30) | 10% (3) | 3.5 to 25.6% |
| Turn latency, median / p90 | 46 s / 66 s, no deadline hits | |

**What it means.** With a 3B model on a CPU, the chat assistant usually kept asking and did not read the report
back. In 17 of the 22 unfinished chats it repeated an earlier question almost word for word. Nothing was lost:

- the safety rules filed the emergencies they recognise at once;
- unfinished chats reach a manager;
- since the run, a chat going in circles reaches a manager while the resident is still in it.

That guard was designed after reading the v3 transcripts, so it is not measured by this run. On the recorded
transcripts it would have flagged all 22, by the resident's fifth message.

**The earlier evaluations still stand** ([ai-eval.md](ai-eval.md)):

| Evaluation | Result |
| --- | --- |
| Deterministic safety rules on held-out v2 (out of sample) | 7 of 13 hard-phrased emergencies caught, 1 of 17 false escalations |
| Chat safety-net scenarios | 8/8 reach a person (0/8 before) |
| The deterministic safety gate in CI | passes |

The earlier live-model runs used a scripted resident who always confirmed, so they measured the model's reading of
a report, not whether a conversation finishes.

## The demo video

**"Relay — From Request to Resolution"** (3:19, 1080p, captions burned in, plus [SRT](https://github.com/elaineh16/yc-hackathon/releases/download/relay-v1.2/relay-launch-demo.srt) and
[VTT](https://github.com/elaineh16/yc-hackathon/releases/download/relay-v1.2/relay-launch-demo.vtt)): [relay-launch-demo.mp4](https://github.com/elaineh16/yc-hackathon/releases/download/relay-v1.2/relay-launch-demo.mp4), on the `relay-v1.2` release, which
stays a draft until approved.

One request, RLY-1485, from the resident's call to a fix she confirmed:

1. Priya calls Relay.
2. The manager sees the case and Relay's suggestion, and sends the offer.
3. The plumber quotes $280, and the manager approves it (over the $250 limit).
4. Priya picks a time, and the work is done.
5. Only Priya confirms the fix.

**What is real** (details: [demo/LAUNCH_SCRIPT.md](demo/LAUNCH_SCRIPT.md#what-is-real-in-the-video)):

- **The call** is the user's own microphone call. Its audio is the ElevenLabs recording, cut only at the end. The
  phone screen during the call is a replay of the stored transcript, timed to the recording, and labelled as a
  replay.
- **Everything after the call** is live interaction with the running app and the local model. Relay AI's
  suggestion in the video was made on camera.
- **The case was returned to the moment it was filed** before recording (`app/e2e/demo/launch-rollback.sql`).
- **The other cases on the dashboards** are standard demo data.
- **No narration.** The video is caption-led. A timed script for the presenter's own voice is in
  [demo/LAUNCH_SCRIPT.md](demo/LAUNCH_SCRIPT.md).

**How it was checked.** It has not yet been watched end to end by a person. The finished MP4 was checked by
machine: sampled every 5 s, frames inspected at full size, and the audio track analysed:

- Relay's lines are heard 0.15 to 0.2 s before they appear on screen, consistently through the call.
- The renderer now fails a file whose length drifts from its timeline. That check caught, and the fix removed, a
  20% slowdown in the first renders.

## Remaining limitations

- **The chat assistant on the local 3B model is not reliable.** It filed 3 of 25 chats the rules did not file
  (above). Residents always have the form, which needs no AI, and every unfinished chat reaches a manager. A larger
  model is a configuration change, and it was not measured.
- **Missed emergencies.** 7 of 10 held-out v3 emergencies were not escalated: 6 chats did not finish and the rules
  missed their wording, and the assistant filed a stalled elevator as routine. In production those chats would
  reach a manager (now within 5 messages), but not as emergency alerts.
- **The voice agent is verified by hand only:** one real microphone call and two automated calls, on the free plan
  (15 call minutes a month). No voice test runs in CI.
- **The benchmark's simulated resident** answers from a script. It does not accept an offer to file, only a
  read-back (3 cases).
- **Email delivery through a real provider** and **the TraceRoot dashboard** were not verified.
- **Fiber AI** was verified live once (2 credits). Every later run used fixtures.
- **One machine.** Every run here used a 16 GB Windows laptop with WSL. The model server's prompt cache had to be
  capped (`LLAMA_ARG_CACHE_RAM=512`) after it exhausted memory once.

## How to run it

See the [README](../README.md#run-it-locally). In short, from `app/`: `wasp start db`, then
`wasp db migrate-dev && wasp db seed`, then `wasp start`, and sign in at http://localhost:3000 as `morgan`, `priya`
or `jo` (password `relay-demo-2026`, local demo accounts only).
