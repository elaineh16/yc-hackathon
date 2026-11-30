# 02. The voice safety net: a call that drops still reaches a person

Found while verifying the ElevenLabs voice intake: the chat safety net ([01](01-intake-safety-net.md)) did not cover calls at all.

## The failure

A voice call runs between the resident's browser and ElevenLabs, not through Relay's server. Before this change, Relay learned about a call only when the voice agent called its `submit_report` client tool.

- **A call that ended before that left nothing in Relay.** This covered every way a call can end early:
  - the resident hung up;
  - the connection dropped;
  - the tab was closed;
  - the agent's model never filed;
  - the tool call failed.

  The resident's words existed only in the call history in the ElevenLabs workspace, which no manager sees.
- **The safety rules never heard a word said on a call.** A gas smell reported by voice depended entirely on the agent's model choosing to file it. It also depended on the agent's own paraphrase keeping the danger words, since the rules read only the description the agent wrote.
- **A second report in the same visit was merged into the first.** The page reused one request id for every call, so after a filing, a second problem reported by calling again returned the first case. The agent then told the resident it was "saved as" the earlier reference. This bug predates V1.2.

## What changed

1. **The browser forwards the call to Relay as it happens** (`recordVoiceEvent`, `pages/resident/VoiceIntake.tsx`).
   - **What it sends:** the call connecting (with the ElevenLabs id for the call), each line of the transcript (the resident's and the agent's), and the end of the call.
   - **Where it is kept:** the lines become an `IntakeConversation` with `channel VOICE`, keyed by the browser's id for the call attempt.
   - **One case either way:** that id is also the request id the agent's `submit_report` sends. Whoever files first, the agent or the rules, the other gets the same case.
   - **In order:** events go one at a time. `submit_report` goes through the same queue, so the end of a call is never processed before a filing the agent asked for just before it.
2. **Every line the resident says is screened by the filing rules, as in a chat.**
   - A possible emergency is filed at once from the resident's own words. Like every report, the words are kept verbatim, with whitespace joined.
   - The case is escalated, and its history says the safety rules filed it from a voice call.
   - The agent's later `submit_report` returns that same case, and the agent reads out its result.
3. **A call that ends with nothing filed goes to the property's managers at once.** It joins the same review queue as chats, now titled "Unfinished reports", where each row says "Voice call" or "Chat".
   - Unlike a chat, a call cannot be resumed, so there is no idle wait.
   - The resident is told that what they said was passed to their property manager, and can call again.
   - Calling again from the same page continues the same report. If the agent then files it, the review is settled.
4. **A call that goes silent without ending reaches a person from the minute sweep.** This covers a closed tab, a crashed browser or lost power. It happens after 5 quiet minutes (`VOICE_IDLE_MINUTES`); chats keep their 30 minutes. A live call is never silent that long, because the agent speaks or asks whether the resident is still there.
5. **The agent's filing closes the call's record.** If the agent files a report that is not an emergency and the resident's own words then read as a possible emergency (for example, "now it's sparking"), the managers get an emergency alert on that case, once per call. Nothing on the case changes by itself: a person decides.
6. **After a filing, the next call is a new report** with a new id. This fixes the merged-report bug.
7. **Calls and chats stay apart.**
   - The chat page only ever opens chats.
   - A chat message cannot be sent into a call.
   - Starting a fresh chat does not close an open call.

## Evidence

**API tests:** `tests/api/voice-safety.test.ts` has 12 tests, added to CI. They need no ElevenLabs account: they send the same events the browser sends.

| Scenario | What is checked |
| --- | --- |
| "There's a strong smell of gas in here." said on a call | Filed within the request (under 5 s), as an emergency, escalated, channel VOICE, from the resident's words only. The agent's later filing returns the same case. The end of the call goes to no one. |
| A call about a dishwasher that ends unfiled | In the managers' queue at once (reason "The voice call ended before anything was filed"), with only the resident's lines. Managers notified ("They said: …"). A repeated end does not add it twice. |
| The same call, by role | A manager of another property gets 404 and the resident 403. Only residents can record calls, and only for their own unit. |
| A manager files it | A case with channel VOICE, history "filed by Morgan Reyes". The resident is told "Morgan Reyes read the transcript of your call". |
| The agent files | The call's record is closed. Its end goes to no one. |
| A call drops, and the resident calls back from the same page | One report. The agent's filing settles the review, and its alert is acknowledged. |
| Danger described after a non-emergency filing | One emergency alert on that case, not repeated. Severity unchanged. |
| A call that goes silent | Not in the queue after 1 minute; in it after 5. A call where the resident said nothing is closed, not queued. |
| Calls and chats | Stay apart, as in item 7. Another resident's call id gives them their own record. Malformed events are refused. |

**Mutation checks:** each guarantee was broken in the dev server's copy, and the voice tests were run against it. Each break was caught, and the restored code passes 12/12.

| Broken on purpose | Tests that failed |
| --- | --- |
| The safety net never files a voice emergency | 1 (the gas call) |
| A call that ends unfiled goes to no one | 5 |
| The chat page can open an open call | 1 |
| The agent's filing does not close the call's record | 3 |
| A silent call waits the chat's half hour | 1 |

**Regression:**
- unit 41/41 (one new test for the voice idle threshold);
- API 109/109, the earlier 97 plus these 12;
- the two chat safety-net browser journeys.

## Live verification (2026-11-29, the user's own ElevenLabs workspace)

The key from the earlier teammate workspace was rejected (`401`). The user created their own account (free plan) and
saved a new key in `app/.env.server`, which is never printed or committed.

1. **Setup.** `app/scripts/elevenlabs-setup.mjs` created the "Relay voice intake" agent and its `submit_report`
   client tool in the user's workspace (no purchase or upgrade). The agent uses Claude Haiku 4.5 with a 5-minute cap
   per call, and `EL_AGENT_INTAKE_ID` points to it. `--check` passed all 11 checks.
2. **Session token.** `startVoiceIntake` returned a WebRTC conversation token in 0.4 s; the key stays on the server.
3. **Two automated calls in Chrome,** with a synthetic voice played into a fake microphone (about 1.2 of the
   free 15 call minutes):
   - **Silent:** the agent greeted Priya by name and nothing was filed. The sweep later closed the call's record as
     ABANDONED, and nobody was asked to review it (the resident said nothing).
   - **A leak report:** the agent asked, read the details back, filed only after "Yes, that's right", and read out
     Relay's result (RLY-1484). In PostgreSQL that is a VOICE case (plumbing, routine, waiting on the manager) and a
     SUBMITTED call record with its 7 lines. Speech recognition dropped "kitchen" from the first line.
4. **The user's own microphone call** (20:38 EST, 99 s): they described a shower head that had come off. The agent
   asked what came off, whether water was still running and whether any was near electrics, read it back, filed on
   "True" and read out RLY-1485. The case, the 15-line transcript, the history and the AI proposals were exported
   before any test reset the data: [docs/evidence/voice-mic-test-RLY-1485.json](../evidence/voice-mic-test-RLY-1485.json).

That call also surfaced a coordinator defect: the local model suggested escalating "There is no danger to people or
the building here". Policy held it back as a suggestion, but it reached the manager as "Relay AI suggests escalating".
Fixed in `0784116`: such a reason is now refused (`tests/unit/escalation-reason.test.ts`).

## Limits

- **It depends on the browser forwarding each line.** If a tab is closed within a second of the resident speaking, their last line may never reach Relay. ElevenLabs keeps the full transcript under the call's id, which Relay records (`externalId`), but Relay does not fetch it. Fetching it would need ElevenLabs' post-call webhook to a public URL, or a fetch by id from the server; neither is built.
- **The screen reads the speech-recognition transcript.** A misheard "gas" is not caught. The agent's own `safety_concerns` still escalate anything it files.
- **It catches only what the rules catch.** The same rules as chat: 7 of the 13 emergencies in held-out v2 (see 01).
- **Danger after a filing only raises an alert.** It does not escalate the case by itself.
- **One report per call.** A second problem needs a second call; the agent's prompt says so.
- **The merged-report fix is client code, with no automated test.** No browser test can hold a real call in CI.
- **Voice is verified by hand.** One automated live call and one real microphone call on the user's workspace, on
  the free plan (15 call minutes a month). There is no voice test in CI.
- **Trivial calls still go to a manager.** A resident who says "sorry, wrong button" and hangs up creates a review item that a manager closes with a note. This is conservative by design.

## Reproduction

```bash
# server with test hooks (no model, fixture Fiber), then:
cd app && npx tsx --test --test-concurrency=1 tests/api/voice-safety.test.ts
```

The live check with the real ElevenLabs agent is `app/e2e/live/voice-check.mjs` (see its README). It is billable, so it is run by hand only.
