# Panel room: two interviewers who take turns - Design Spec

- **Date:** 2026-11-29
- **Status:** draft, not approved for implementation. Waits on the owner's answers under "Open questions".
- **Implements:** task 3.5 of [implementation-plan.md](implementation-plan.md) (second and third rooms), the panel part only.
- **Builds on:** the v1 code in pull requests 3 and 4 (branch `build/interview-room-v1` and `work/pr3-review-ready`). None of the files this spec changes exist on `main` yet, so the plan runs only after those two pull requests land, or on a branch cut from `work/pr3-review-ready`.
- **Surface:** the local voice server, the room screen and the report screen. No new screen.

## 1. Problem

Every session today has one interviewer: one persona, one voice, one position in the room. The setup screen already offers a "Panel room" card, but picking it changes nothing, and its fallback text even says "A long table, one voice." A candidate who rehearses here never practises hearing a second person take over the questions, or answering someone who sits in a different place from the one who asked the last question.

## 2. What it does for the owner

The owner picks the panel room on the setup screen and gets a session with two interviewers at two seats. They take turns by question: one asks a bank question and its follow-ups, the other asks the next one. Each has a voice of their own and speaks from their own place in the room. Captions, the session log, the report and the markdown export say which interviewer spoke each line. Everything else (the bank, the follow-up rules, the timing, the feedback pass) works as it does now.

Whether panel interviews matter for the interviews the owner is preparing for is not known here. **[Gap: Needs Nick. This spec assumes the piece is worth building because the plan lists it; the owner confirms or drops it.]**

## 3. Scope and non-goals

**In scope**
- A `rooms/panel-room.json` record with two interviewer anchors.
- Sessions in a room of kind `panel` with two or more anchors get two speakers.
- Turn-taking by bank question, with fixed rules for the opening, closing and silence lines.
- A second voice per interviewer style, chosen from the voices the local Kokoro server already has.
- The voice of each speaker routed through its own spatial panner at its own anchor, and one marker per anchor that pulses only for the speaker who is talking.
- Speaker labels in captions, the report transcript, the "heard at" line of a quote and the markdown export.
- The setup card text for the panel room.

**Non-goals**
- The video-call corner (the other half of task 3.5). Its only new code is a screen-shaped plane in the scene, which cannot be judged without a real Marble room.
- Generating the panel room in Marble. That is the owner's account and generations (task 0.2). Until a real splat exists, the panel room runs on the flat backdrop or on the public sample splat through the existing `?splat=` override.
- Two different personas. Both interviewers use the chosen style's persona in v1 (see open question 2).
- More than two speakers.
- Speakers talking to each other, handing over in words ("my colleague will ask the next one"), or interrupting each other.
- Changes to the feedback pass, the rubric or quote verification. The report grades the candidate's answers, which do not depend on who asked.
- Two voices with the browser `speechSynthesis` provider. With `TTS_PROVIDER=browser` both speakers use the browser voice; captions still label them.

## 4. Design

### 4.1 Data

Additions to `shared/types.ts`, all optional so existing sessions and rooms load unchanged:

```ts
type Room = {
  // existing fields
  description?: string;                // one line for the setup card
};

type InterviewerProfile = {
  // existing fields
  panelVoiceId: string;                // voice of the second interviewer in a panel
};

type Session = {
  // existing fields
  speakerCount?: number;               // 2 in a panel session; absent means 1
};

type Turn = {
  // existing fields
  speaker?: number;                    // interviewer turns in a panel session: 0 or 1
};
```

`speakerCount` is fixed when the session is created and stored in `session.json`, so a later edit to the room file does not change a session that already ran.

Speaker `k` sits at `room.interviewerAnchors[k]` and speaks with `k === 0 ? profile.voiceId : profile.panelVoiceId`.

`rooms/panel-room.json` holds two anchors, labelled "Interviewer on the left" and "Interviewer on the right", with placeholder positions and the same "unmeasured placeholder values" note the office room carries. The seat and anchor positions are measured from the real splat once it exists.

### 4.2 Who speaks when

One rule, derived from engine state that already exists, so the engine state version stays at 1 and no saved state needs migrating:

| Line | Speaker |
|---|---|
| Opening | 0 |
| Bank question number `n` (1 for the first one asked) | `(n - 1) % speakerCount` |
| Follow-ups and bank hints for that question | the speaker who asked it |
| Silence prompt and offer to move on | the speaker of the current question |
| Closing | 0 |

The question number is the position of the question's id in `usedIds`. Every `next()` call already produces lines for one question at most (an opening comes with the first question, and the first question belongs to speaker 0), so every interviewer turn has exactly one speaker. A test pins this.

In a panel session the opening uses a panel line per style (`FixedLines.panelOpening`), which says that two people will ask questions. The other fixed lines stay as they are.

### 4.3 Server

- `createSessionService` gets `roomsDir` and looks the room up at `create()`. `speakerCount` is 2 when the room's `kind` is `"panel"` and it has at least 2 anchors; otherwise it is not set. An unknown room id keeps today's behaviour (one speaker, no error).
- `createEngine` gets `speakerCount` (default 1). `EngineSentence` gets `speaker?: number`, set only when `speakerCount` is above 1, because existing tests compare whole sentence objects. The engine gets `upcomingSpeaker(): number`, the speaker of the question `upcomingQuestion()` returns (always 0 with one speaker).
- The turn handler synthesizes each sentence with its speaker's voice and prepares the upcoming question with the upcoming speaker's voice. A wrong voice here does not fail; it turns the prepared audio into a cache miss and adds about a second to the gap, so a test pins it.
- In a panel session the `sentence` line carries `speaker` and the interviewer `Turn` stores it. In a one-speaker session neither carries it, so the wire format and logs of existing sessions do not change.
- The model warm-up is unchanged: both speakers use the same persona, so the system prompt for a question is the same whoever asks it.

### 4.4 App

- `api.ts`: the `sentence` line type gets `speaker?: number`. `SessionDetail` already returns the session, so the room screen reads `speakerCount` from it.
- `session/loop.ts`: passes `speaker` from the sentence line into each `PlaybackItem`, held or not, and adds the key only when the line has it.
- `audio/playback.ts`: `PlaybackItem` gets `speaker?: number`. The playback keeps one `GainNode` per speaker, made on first use, each connected to the context destination and to the level analyser. `speakerOutput(k: number): AudioNode` returns that node, `output` stays as `speakerOutput(0)`, and `currentSpeaker(): number | undefined` says whose item is playing. `onSentenceStart` events carry `speaker`.
- `screens/Room.tsx`: while the room shows, one spatial voice per speaker (`createSpatialVoice` with `speakerOutput(k)` and anchor `k`). The caption line is prefixed with "Interviewer 1" or "Interviewer 2" in a panel session. Speaking stops all speakers, as it stops one today.
- `room/RoomView.ts`: one marker per anchor up to `speakerCount`. `setMarkerLevel(level, speaker = 0)` drives the active speaker's marker; the others decay to rest.
- `screens/reportView.ts`: `speaker(t)` returns "Interviewer 1" or "Interviewer 2" when the turn has a `speaker` (only panel turns do) and "Interviewer" otherwise. The report transcript, the quote line and `transcriptMarkdown` use it.
- `screens/Setup.tsx`: the panel card reads "A long table, two interviewers." The fallback list changes to match, and cards show `description` from the room record when the server sends one.

## 5. Acceptance criteria

- **AC-20** In a panel session of 5 minutes or more with at least two bank questions asked, interviewer turns come from both speakers, every turn of one bank question has the same speaker, and consecutive bank questions alternate.
- **AC-21** Each speaker's audio is rendered with that speaker's voice id, including the prepared upcoming question. Read from the session log and the TTS calls in tests, and in a live run from the per-turn audio files.
- **AC-22** With the room showing, each speaker's voice comes from its own anchor: the panner for speaker `k` sits at `interviewerAnchors[k]`, checked by numbers as in `docs/phase-3-notes.md`, and by ear with headphones (owner).
- **AC-23** Captions, the report transcript and the markdown export label every interviewer line of a panel session with its speaker, and a one-speaker session reads exactly as today.
- **AC-24** A session in the interview office, and every session log written before this change, loads and runs unchanged: the existing test suite passes without edits to its expectations.

## 6. How it will be tested

- **Unit (server):** engine speaker rule for opening, questions, follow-ups, hints, silence lines and closing; one speaker per `next()` call; `upcomingSpeaker` matches the next question; `speakerCount` is set only for a panel room with two anchors; sentence lines and turns carry `speaker` in a panel and omit it otherwise; synthesize and prepare use the right voice.
- **Unit (app):** playback routes items to their speaker's node and reports `currentSpeaker`; the loop passes `speaker` through held and unheld sentences; speaker labels in `reportView`; `setMarkerLevel` moves only the active marker.
- **Planted check:** the voice test must fail with the voice choice switched back to `profile.voiceId`, as the warm-up test did in PR 4.
- **Headless run:** `scripts/e2e-fake-mic.mjs` with a new `--room panel-room` option, 5 minutes, fake TTS or Kokoro. Read the session log for AC-20, the audio file names and the `speaker` fields for AC-21, and run `scripts/verify-report.ts` to confirm the report still verifies its quotes.
- **Browser pane:** a panel session renders with captions labelled per speaker in Chrome. With `?splat=` pointing at the public sample, read both panners' positions and azimuths from `window.__room` (AC-22 by numbers).
- **Not verifiable by an agent:** Safari (remote automation is off on this Mac), headphones, and a real Marble panel room. These go in the pull request as "not verified".

## 7. Risks

- **The rule is judged without a room.** Decision 6 of 2026-11-21 held the panel code back for this reason. The turn-taking, the voices and the labels can be judged now on the flat backdrop; only the seat and anchor positions need the real room. If the owner would rather wait, the plan stops before task 4.
- **Two voices that sound alike.** The second voice for each style is my pick from Kokoro's list. The owner listens and changes `panelVoiceId` in `profiles.ts`; no code depends on the choice.
- **Kokoro latency with two voices.** Each voice is a separate embedding in the same model, so no new download and no second process. Whether switching voices adds render time is unmeasured; the headless run records `ttsFirstAudioMs` per speaker.
- **Turn-taking gap.** The upcoming question is prepared with the upcoming speaker's voice, so moving on stays a cache read. If that wiring is wrong, every second question pays a fresh render; the planted check covers it.
- **Caption box as one live region** (an open review point from PR 4). A speaker label added to each caption is re-read with the rest. The fix for that review point covers this too.

## 8. Open questions

1. Build the panel now, judged on the flat backdrop, or wait for a real Marble panel room (decision 6)? **Recommended: build now; the anchor positions are data and change later without code.**
2. Same persona for both interviewers, or a contrasting pair (for example the chosen style plus "Probing")? **Recommended: same persona in v1, so the style the owner picks means what it says and the prompt cache keeps one prefix per question.**
3. Labels: "Interviewer 1" and "Interviewer 2", or the anchor labels ("Interviewer on the left")? **Recommended: numbers, because the report has no room record and the labels stay the same everywhere.**
4. Is the panel opening wording right? Drafts per style are in the plan, task 2. **Recommended: accept the drafts and change them after one listen.**
5. Is panel practice worth the piece at all for the owner's interviews (section 2)? **Recommended: yes, since the plan and the setup screen already promise it; the owner decides.**

## 9. File touch list

| File | Change |
|---|---|
| `shared/types.ts` | `Room.description`, `InterviewerProfile.panelVoiceId`, `Session.speakerCount`, `Turn.speaker` |
| `rooms/panel-room.json` | new, two anchors, placeholder positions |
| `rooms/interview-office.json` | `description` |
| `server/src/interviewer/profiles.ts` | `panelVoiceId` per style, `FixedLines.panelOpening` |
| `server/src/interviewer/engine.ts` | `speakerCount` option, `EngineSentence.speaker`, `upcomingSpeaker()` |
| `server/src/session.ts` | room lookup, `speakerCount`, per-speaker voice, `speaker` on lines and turns |
| `server/src/index.ts` | pass `roomsDir` to the session service |
| `app/src/api.ts` | `speaker` on the sentence line |
| `app/src/session/loop.ts` | pass `speaker` to playback |
| `app/src/audio/playback.ts` | per-speaker output nodes, `currentSpeaker()` |
| `app/src/room/RoomView.ts` | one marker per speaker |
| `app/src/screens/Room.tsx` | one spatial voice per speaker, caption label |
| `app/src/screens/reportView.ts`, `Report.tsx` | speaker labels |
| `app/src/screens/Setup.tsx` | panel card text, `description` |
| `scripts/e2e-fake-mic.mjs` | `--room` option |
| `docs/phase-3-notes.md`, `docs/implementation-plan.md` | results and ticked steps |
