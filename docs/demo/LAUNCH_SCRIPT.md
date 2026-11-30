# "Relay — From Request to Resolution": narration script

For the presenter to record in their own voice, over the caption-led cut (`relay-launch-demo.mp4`). The video
works without narration: every point below is also on screen as a caption. Timings are for the current cut and are
approximate (±1 s). Speak at an easy pace: the lines are written to fit with room to spare.

**During the call (0:09 to 1:33), say nothing.** The real call plays with its own audio. Your narration resumes when
the phone shows Priya's request.

| Time | On screen | Say |
| --- | --- | --- |
| 0:00 | Title over Priya's phone | "This is Relay." |
| 0:04 | Priya opens Relay and taps to talk | "Priya's shower head just came off. She opens Relay and just talks." |
| 0:09 | **The call** (real audio, replayed on the phone) | *(silence: let the call play)* |
| 1:33 | Her request on her phone | "The moment she confirms, the report is filed, and she can see who has it and what happens next." |
| 1:40 | Morgan's command center | "Morgan manages the building. Relay shows her what needs her first." |
| 1:46 | The case: Priya's report, Relay's reading | "She sees what Priya reported, as Priya confirmed it on the call, kept apart from what Relay understood, and why it's urgent." |
| 1:55 | Relay's suggestion and the offer | "Relay suggests an approved plumber. It proposes, Morgan decides, and one click sends the offer." |
| 2:08 | Jo, the plumber, on her phone | "Jo gets the job on her phone, quotes two hundred and eighty dollars, and offers two times." |
| 2:24 | Morgan approves the estimate | "That's over the building's limit, so the money decision goes to Morgan. Never to the AI." |
| 2:34 | Priya picks a time | "Priya picks a time, and the visit is confirmed for everyone." |
| 2:42 | Jo does the work | "Jo does the repair, and records exactly what she did." |
| 2:52 | Priya confirms the fix | "But finished work isn't a solved problem. Only Priya can say it's fixed." |
| 3:01 | The case record | "One report, three people, one case, and every step on the record." |
| 3:12 | End card | "Relay. From request to resolution." |

## Recording tips

- Record in a quiet room, about a hand's width from the microphone, at the same distance throughout.
- Read each line once as a separate take, and leave a second of silence before and after it. Mistakes are fine: say
  the line again.
- Save as WAV or high-quality MP3. Put the takes in one folder named by their start time (for example `1-35.wav`),
  and they can be placed at the times above and mixed under the captions.

## What is real in the video

- **The call** is the real call from the microphone test of 2026-11-29: the user, speaking as Priya, with Relay's
  ElevenLabs voice agent. Its audio is the recording from ElevenLabs, cut only at the end. The phone screen during
  the call is a **replay**: the transcript lines Relay stored for that call, shown in the voice screen's own design
  at the moments they were spoken. The video labels it "Replay of a real call · audio as recorded".
- **Everything after the call** is live interaction with the running app, recorded in Chrome as it happened, on the
  same case (RLY-1485). Before recording, that case was returned to the moment it was filed. The test's later
  actions were removed: a first AI review whose escalation suggestion was a defect since fixed, and an offer the user
  made and withdrew while exploring. The untouched record is in `docs/evidence/voice-mic-test-RLY-1485.json`.
- **The other cases on the dashboards** are the standard demo data (`app/scripts/demo-data.ts --no-reset`), created
  through the app's API by the fictional demo accounts just before recording, so the manager's queue looks like a
  working week. Only RLY-1485 is followed.
- **Edits:** trims at the start and end of each scene, some stretches played up to 1.5 times faster, zooms and
  captions. Nothing on screen is mocked, and outcomes are never changed.
