<div align="center">

# Relay

**Maintenance requests, from report to resolution.**

A resident reports a problem by voice, chat or form. Relay files it, lines up an approved contractor, keeps
approvals and visits on track, and follows up until the resident confirms the fix. Relay's AI proposes; people
decide.

[**▶ Watch the 3-minute demo**](https://github.com/elaineh16/yc-hackathon/releases/download/relay-v1.2/relay-launch-demo.mp4) · [See the product](#the-product) · [How it works](#how-it-works) ·
[Engineering](#engineering-deep-dive) · [Run it](#run-it-locally)

</div>

## Watch it

[![Relay, from request to resolution: a resident's real call, the manager, the contractor and the fix](docs/screenshots/v1.2/video-thumbnail.png)](https://github.com/elaineh16/yc-hackathon/releases/download/relay-v1.2/relay-launch-demo.mp4)

**[Relay — From Request to Resolution](https://github.com/elaineh16/yc-hackathon/releases/download/relay-v1.2/relay-launch-demo.mp4)** (3:19, 1080p, captions:
[SRT](https://github.com/elaineh16/yc-hackathon/releases/download/relay-v1.2/relay-launch-demo.srt) · [VTT](https://github.com/elaineh16/yc-hackathon/releases/download/relay-v1.2/relay-launch-demo.vtt))

One request from start to finish, recorded from the running app:

- a resident calls Relay's voice agent about a shower head that came off;
- the property manager sees the case, with Relay's suggestion, and sends the job;
- the plumber accepts and quotes, and the manager approves the money;
- the resident picks a time, the work is done, and only she can confirm the fix.

**What is real.** The call is a real call, made by a person speaking into a microphone, with its real audio; the
phone screen during the call replays its transcript as Relay stored it, and says so. Everything after the call is
live interaction with the app, recorded as it happened.
[What was edited](docs/demo/LAUNCH_SCRIPT.md#what-is-real-in-the-video).

## The product

| Residents report in their own words | Managers see what needs them first |
| --- | --- |
| ![A resident talking to Relay on a phone](docs/screenshots/v1.2/resident-report-voice-mobile.png) | ![The manager's command center](docs/screenshots/v1.2/manager-command-center-desktop.png) |

| One case: what was said, what Relay understood, what it proposes, and what happened |
| --- |
| ![The case workspace](docs/screenshots/v1.2/manager-case-approval-desktop.png) |

| Contractors work from their phone | Residents follow every step | Money is a person's decision |
| --- | --- | --- |
| ![A contractor's job on a phone](docs/screenshots/v1.2/contractor-job-mobile.png) | ![A resident's request on a phone](docs/screenshots/v1.2/resident-case-mobile.png) | ![Approving an estimate on a tablet](docs/screenshots/v1.2/manager-case-approval-tablet.png) |

Every screen at 1440, 1024, 768 and 390 pixels wide: [docs/screenshots/v1.2/](docs/screenshots/v1.2/).

## How it works

```mermaid
flowchart TD
  R([Resident reports<br/>voice · chat · form]) --> C[The server files the case<br/>safety rules can only raise severity]
  C --> H{Possible hazard<br/>or lockout?}
  H -->|yes| P([A person handles it])
  H -->|no| AI[Relay AI reviews the case<br/>and proposes the next step]
  AI --> M[Manager sends the offer<br/>to an approved contractor]
  M --> K[Contractor accepts,<br/>quotes, proposes times]
  K --> AP[Manager approves the money<br/>above the building's limit]
  AP --> T[Resident picks a time]
  T --> W[Contractor does the work]
  W --> Q{Resident:<br/>is it fixed?}
  Q -->|yes| D([Resolved])
  Q -->|no| RO[Reopened] --> AI
```

Every case always has a state, an owner, a next step and a history that says who did each thing: the resident,
the manager, the contractor, Relay, or Relay's AI.

- **Three ways to report.** Talk to Relay's voice agent (ElevenLabs), chat with it, or use a plain form that needs
  no AI. Relay asks before filing a vague report, checks for danger, and reads the details back.
- **Nothing gets lost.** A possible emergency is filed at once by deterministic rules, whatever the model is doing.
  A chat or call that ends before anything is filed, or a chat that goes in circles, goes to a manager with the
  resident's own words.
- **AI that proposes.** On every change, Relay's coordinator reads the case and proposes the next step: a vendor,
  an update to the resident, or an escalation. Policy decides what may run; spending and closing a case are always
  a person's decision.
- **Vendors when there are none.** When a building has no approved contractor for a trade, Relay can search for
  local businesses (Fiber AI). Nothing it finds is contacted until a manager verifies and approves it.
- **Follow-up until it is fixed.** In-app notifications and optional email, bounded reminders, and a resolution
  only the resident can confirm.

---

# Engineering deep dive

## Architecture

| Layer | Technology |
| --- | --- |
| App | [Wasp](https://wasp.sh) 0.22: React 19, Node, Prisma 5, PostgreSQL; Tailwind CSS 4, Radix, IBM Plex |
| Case engine | A state machine. Each transition runs under a row lock in one transaction, with idempotency keys |
| Background work | pg-boss jobs: chat turns, coordinator reviews, vendor discovery, and a minute sweep for deadlines and lost work |
| AI | Any OpenAI-compatible model; by default local Ollama `qwen2.5:3b` (free, offline, private). Bounded tool loops; deterministic policy modules decide |
| Integrations | ElevenLabs Agents (voice), Fiber AI SDK (vendor discovery), nodemailer (email; Mailpit locally), TraceRoot (traces) |
| Tests | Node test runner (unit and HTTP API), Playwright in Chrome, a production-path AI benchmark, GitHub Actions |

```mermaid
flowchart LR
  UI[React client<br/>resident · manager · contractor] -->|operations| S[Server<br/>auth, roles, rate limits]
  V[ElevenLabs voice agent] -->|client tool + call events| UI
  S --> E[Case engine<br/>row lock → state machine → one transaction]
  E --> DB[(PostgreSQL)]
  DB -->|durable trigger| J[pg-boss jobs]
  J -->|bounded tool loop| LLM[Language model]
  J --> FB[Fiber AI]
  J --> ML[SMTP]
  J -->|proposals| PO{{Policy}} --> E
```

## AI architecture

- **The model reads and proposes; deterministic code decides.** Both agents act only through tools. Each tool call
  passes validation and policy before anything changes, and every run is stored with each call's arguments and
  real result ([agents, tools and policy](docs/agents.md)).
- **Intake agents (chat and voice)** file through the same server path as the form. The server, not the model,
  saves the case and writes the confirmation. Deterministic safety rules re-read the resident's own words and can
  only raise severity.
- **The coordinator** can only offer approved vendors and suggest escalation. It cannot approve money, schedule,
  close a case or contact a discovered business. An escalation runs on its own only when the safety rules agree;
  otherwise it is a suggestion, and only if the model's reason names a danger.
- **Safety nets with no model in the path:**
  - [chat](docs/engineering/01-intake-safety-net.md): a possible emergency is filed from the resident's words, and
    an unfinished chat goes to a manager;
  - [voice](docs/engineering/02-voice-safety-net.md): the same for calls, including a call that drops.
- **Prompt injection is contained by design.** Untrusted text is quoted as data, the tools cannot do anything
  dangerous, and replies to residents pass a guard.

## Reliability engineering

- **One transaction per state change,** under a row lock, with idempotency keys. Retries and double submits are
  harmless.
- **Nothing fails silently.** Lost jobs are re-queued. A failed AI review is reported to the manager. An outage of
  the model, Fiber or email falls back to the manual path, and the case says so.
- **V1.2 workflow fixes,** each shown by a test that failed before the fix and by a deliberate break that a test
  caught ([03-workflow-correctness](docs/engineering/03-workflow-correctness.md)):
  - reminders in a second verification or approval round;
  - no confirmation of a visit that has started;
  - no double-booking a home across two vendors;
  - a charge ledger that keeps vendor-search spend within its daily budget across processes, counting calls that
    may have cost credits;
  - a deadline on every AI review, with one queued review per case.
- **Security review:** 1 high and 8 medium issues found, each fixed or documented, with regression tests
  ([docs/security.md](docs/security.md)).

## Measured results

All numbers come from logged runs in [docs/evidence/](docs/evidence/). The full picture, including what failed, is
in [docs/FINAL_RELEASE.md](docs/FINAL_RELEASE.md).

| What was measured | Result |
| --- | --- |
| Unit, API, browser journeys, and agents on the real model, on the final code | 52/52, 121/121, 18/18, 2/2 ([logs](docs/evidence/)) |
| The deterministic safety gate (in CI) | passes |
| Chat reports that reach a person when the assistant fails | 8/8 scenarios (0/8 before V1.2) |
| Voice, live | the user's own microphone call: read back and filed (RLY-1485) |
| **Production-path chat intake, blind held-out v3, one run** ([04](docs/engineering/04-production-path-eval.md)) | **8 of 30 chats filed** within the turn limit: 5 by the safety rules, 3 by the assistant |
| Emergencies escalated on held-out v3 | 3 of 10, all by the safety rules |

**The weak point is the chat assistant on a small local model.** With `qwen2.5:3b` on a laptop CPU it usually kept
asking instead of reading the report back. In 17 of the 22 unfinished chats it repeated an earlier question. Nothing
was lost:

- the rules file the emergencies they recognise at once;
- an unfinished chat goes to a manager;
- since that run, a chat that goes in circles reaches a manager while the resident is still in it.

## Run it locally

You need WSL2 or Linux with Node.js 24.22.1+, Docker, and the Wasp CLI 0.22 (`npm i -g @wasp.sh/wasp-cli@0.22.0`).

```bash
# 1. Optional local services (free)
docker run -d --name relay-ollama -p 11434:11434 -v relay-ollama:/root/.ollama \
  -e LLAMA_ARG_CACHE_RAM=512 ollama/ollama                          # the model (cache capped: see docs/engineering/04)
docker exec relay-ollama ollama pull qwen2.5:3b
docker run -d --name relay-mailpit -p 1025:1025 -p 8025:8025 axllent/mailpit   # test inbox on :8025

# 2. The app
cd app
cp .env.server.example .env.server    # then set FIBER_MODE=fixture (fictional businesses) or a FIBER_API_KEY
wasp start db                         # terminal 1: PostgreSQL in Docker
wasp db migrate-dev && wasp db seed   # terminal 2, once (if it waits for a terminal, add < /dev/null)
wasp start                            # client http://localhost:3000, server http://localhost:3001
npx tsx scripts/demo-data.ts          # optional: a populated demo (RELAY_TEST_HOOKS=true, FIBER_MODE=fixture; resets cases)
```

Sign in as `morgan` (manager), `priya` (resident) and `jo` (contractor) in three windows, and follow one report from
start to finish ([walkthrough](docs/demo.md)).

**Voice (optional).** Create an ElevenLabs account, put `ELEVENLABS_API_KEY` in `app/.env.server`, then run
`node scripts/elevenlabs-setup.mjs` from `app/`. It creates the "Relay voice intake" agent and its `submit_report`
tool in your workspace (private: only tokens issued by Relay's server can start a call) and writes
`EL_AGENT_INTAKE_ID` into `.env.server`. `--check` verifies the setup. The "Talk to Relay" tab then appears for
residents.

> **Demo accounts are for local development only.** `wasp db seed` creates fictional accounts that all use the
> password `relay-demo-2026`. Never seed them into a shared or production database.

| Username | Role | Where |
| --- | --- | --- |
| `priya`, `daniel` | Resident | Maple Court Apartments, units 4B and 2B |
| `noor` | Resident | Birch House, unit 101 |
| `morgan` / `taylor` | Property manager | Maple Court Apartments / Birch House |
| `sam` / `jo` | Contractor | Northside Plumbing / Harbour Plumbing & Drain |
| `ana` / `lee` | Contractor | BrightSpark Appliance Repair / Evergreen Heating & Cooling |

All people, buildings and vendors are fictional; emails use the reserved `.test` domain.

## Testing

From `app/`, with the dev server running in test mode (`RELAY_TEST_HOOKS=true`, `FIBER_MODE=fixture`, Mailpit on
:1025). The suites reset all cases, and refuse to run against a server that could make real Fiber AI calls.

```bash
npx tsx --test tests/unit/*.test.ts                                  # unit: rules, policy, safety net, limits
npx tsx --test --test-concurrency=1 tests/api/*.test.ts              # HTTP API (model off: LLM_DISABLED=true)
cd e2e && npx playwright test journey                                # browser journeys in Chrome
npx tsx --test --test-concurrency=1 tests/api/agent.test.ts          # agents on the real model (model on)
npx tsx tests/eval/production.ts --dataset heldout.v3.json           # the production-path benchmark (model on)
SCREENS=1 npx playwright test screens                                # screenshots at four widths, with an overflow check
```

GitHub Actions runs the type check, unit tests, the safety gate, the API suites and the browser journeys on every
push.

## Limitations

- **The chat assistant needs a stronger model than the free local default** (above). The form needs no AI, and a
  larger model is a configuration change that was not measured.
- **The safety rules miss some emergencies phrased in unusual ways:** 7 of 13 caught on held-out v2, and 7 of 10
  held-out v3 emergencies were not escalated, mostly because the chat never finished.
- **Voice is verified by hand only:** one real microphone call and two automated calls, on a free ElevenLabs plan.
- **Fiber AI was verified live once** (2 credits). Email was verified only with a local capture server.
- **Local only:** no hosted deployment. The demo accounts are fictional and for development only.

Everything else, with the evidence: [docs/FINAL_RELEASE.md](docs/FINAL_RELEASE.md#remaining-limitations).

## Team and origins

Relay started at the YC Startups × ElevenLabs hackathon in November 2026. The hackathon team:
**Sandeep Kumar** ([@s2002kumar](https://github.com/s2002kumar)), **Luke** ([@der1py](https://github.com/der1py)),
**Niranjan Hablani** ([@itsniranjan12](https://github.com/itsniranjan12)) and **Elaine Hong**
([@elaineh16](https://github.com/elaineh16), the repository's owner).

- **The hackathon build** is tagged
  [`hackathon-final`](https://github.com/elaineh16/yc-hackathon/tree/hackathon-final). Its original documents are in
  [docs/archive/](docs/archive/).
- **Relay V1, V1.1 and V1.2** were built from it on the `relay-v1` branch by Sandeep Kumar, working with Claude
  (credited as co-author in those commits). The hackathon contributors' history is preserved.

Further reading: [architecture](docs/architecture.md) · [workflow and states](docs/workflow.md) ·
[agents](docs/agents.md) · [vendor discovery](docs/fiber.md) · [notifications](docs/notifications.md) ·
[AI evaluation](docs/ai-eval.md) · [engineering notes](docs/engineering/) · [security review](docs/security.md) ·
[final release notes](docs/FINAL_RELEASE.md).
