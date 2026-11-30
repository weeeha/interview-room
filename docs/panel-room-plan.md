# Panel Room Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sessions in the panel room have two interviewers who take turns by bank question, each with their own voice, anchor, marker and label.

**Architecture:** The speaker of every interviewer line is derived from engine state that already exists (the question's position in `usedIds`), so no state migration is needed. The server picks the voice per sentence and tags sentence lines and turns with `speaker` only in panel sessions, so one-speaker sessions keep their exact wire format and logs. The app gives each speaker its own output node, spatial panner and marker.

**Tech Stack:** TypeScript, Node, Hono, React 19, Web Audio, three.js with Spark, vitest. No new dependency.

**Spec:** [docs/panel-room-spec.md](panel-room-spec.md). Read it first; section 4.2 holds the speaker rule.

**Start point:** this plan edits files that exist only in pull requests 3 and 4. Before task 1, check that `work/pr3-review-ready` (or `main`, once both have landed) has `server/src/interviewer/engine.ts` with `warmMessages`, then cut `build/panel-room` from it. If neither has it, stop and ask the owner.

## Global Constraints

- Branch `build/panel-room`, one draft pull request. Never push to `main`, never merge or close a pull request.
- Budget is $0. No new download, no new service, no paid provider. Only the voices the local Kokoro server already lists (`curl -s http://127.0.0.1:8943/health`).
- Media stays out of git: no splat, no recording, no session folder, no real question bank.
- One-speaker sessions must not change: the whole existing suite passes with no edit to an existing expectation (AC-24). New fields are added only when `speakerCount` is above 1.
- `unslop` runs before task 5 and again before calling task 6 done, as the main plan requires for the room and report screens.
- Chrome and Safari both run a UI check before it is called done. Safari automation is off on this Mac, so any Safari step an agent cannot run is reported as not verified, never as done.
- Check `uptime` before trusting a slow or flaky run; above 50, rerun later.
- Public prose (docs, pull request text, copy in the app): no em dashes, no exclamation marks.
- The full check before every commit: `npm test`, `npm run typecheck`, `npm run lint`, all clean.

## Review Focus

1. **A session saved before this change is resumed** after a server restart (no `speakerCount` in `session.json`): it runs with one speaker and its lines carry no `speaker`. Test: `test_session_without_speaker_count_resumes_as_one_speaker` (task 3).
2. **The panel room file is edited down to one anchor** by the owner while measuring the real room: sessions start with one speaker and nothing throws. Test: `test_panel_room_with_one_anchor_has_one_speaker` (task 3).
3. **The candidate interrupts the second interviewer:** every speaker's audio stops, not only speaker 0's. Test: `test_stop_silences_every_speaker` (task 4).
4. **Browser voice provider in a panel** (`TTS_PROVIDER=browser`): items have no url, so they cannot be routed, but captions still need the speaker. Test: `test_sentence_start_carries_the_speaker_for_spoken_items` (task 4).
5. **The room fails to load in a panel session:** the flat backdrop shows, both voices still differ, captions are labelled. Check: the flat-backdrop pass in task 5 step 6.

---

### Task 1: Room record, profile voices and panel opening lines

**Files:**
- Modify: `shared/types.ts` (`Room`, `InterviewerProfile`, `Session`, `Turn`)
- Create: `rooms/panel-room.json`
- Modify: `rooms/interview-office.json` (add `description`)
- Modify: `server/src/interviewer/profiles.ts`
- Create: `server/src/interviewer/profiles.test.ts`
- Test: `server/src/routes/rooms.test.ts`

**Interfaces:**
- Produces: `Room.description?: string`, `InterviewerProfile.panelVoiceId: string`, `Session.speakerCount?: number`, `Turn.speaker?: number`, `FixedLines.panelOpening: string`, and the room id `panel-room`.

- [ ] **Step 1: Write the failing tests**

In `server/src/interviewer/profiles.test.ts`:

```ts
it("test_each_style_has_a_distinct_panel_voice", () => {
  for (const p of PROFILES) {
    expect(p.panelVoiceId).toBeTruthy();
    expect(p.panelVoiceId).not.toBe(p.voiceId);
  }
});

it("test_panel_opening_says_two_people_will_ask", () => {
  for (const p of PROFILES) {
    const line = linesFor(p).panelOpening;
    expect(line).toMatch(/two of us/i);
    expect(line).not.toMatch(/[!\u{2013}\u{2014}]/u);
  }
});
```

In `server/src/routes/rooms.test.ts`:

```ts
it("test_panel_room_has_two_anchors", () => {
  const panel = listRooms("./rooms").find((r) => r.id === "panel-room");
  expect(panel?.kind).toBe("panel");
  expect(panel?.interviewerAnchors).toHaveLength(2);
  expect(panel?.description).toBe("A long table, two interviewers.");
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run server/src/interviewer/profiles.test.ts server/src/routes/rooms.test.ts`
Expected: FAIL (`panelVoiceId` undefined, `panelOpening` undefined, panel room not found).

- [ ] **Step 3: Add the types, the room and the profile values**

`panelVoiceId` values (all on the Kokoro list; the owner may change them after a listen): warm `bm_george`, neutral `bf_isabella`, probing `am_adam`.

`panelOpening` copy, fixed here:
- warm: "Hi, thanks for coming in. There are two of us today, and we will take turns with the questions. Take your time with each answer. Let's start."
- neutral: "Hello, thanks for joining. There are two of us today, and we will take turns asking questions. Let's begin."
- probing: "Hello. There are two of us today. We will take turns, and we will dig into the details. Let's begin."

`rooms/panel-room.json`: `id` `panel-room`, `label` "Panel room", `kind` `panel`, `description` "A long table, two interviewers.", `splatPath` `media/rooms/panel-room/room.spz`, `sourcePrompt` copied from the prompt in `spike/prompts/panel-room.md` (already written for task 3.5), `coordinateConvention` `marble_raw_opencv`, seat `{ position: [0, 1.2, 0], yawDeg: 0, lookLimitDeg: 70 }`, anchors `[{ position: [-0.8, 1.2, -2], label: "Interviewer on the left" }, { position: [0.8, 1.2, -2], label: "Interviewer on the right" }]`, and the same `note` wording the office room uses about unmeasured placeholder values. Office `description`: "One interviewer across a desk."

- [ ] **Step 4: Run the tests and the full check**

Run: `npx vitest run server/src/interviewer/profiles.test.ts server/src/routes/rooms.test.ts && npm test && npm run typecheck && npm run lint`
Expected: PASS, and the existing suite unchanged.

- [ ] **Step 5: Commit**

```bash
git add shared/types.ts rooms/ server/src/interviewer/profiles.ts server/src/interviewer/profiles.test.ts server/src/routes/rooms.test.ts
git commit -m "Panel: room record, second voice per style and panel opening lines"
```

---

### Task 2: Engine speaker rule

**Files:**
- Modify: `server/src/interviewer/engine.ts`
- Test: `server/src/interviewer/engine.test.ts`

**Interfaces:**
- Consumes: `FixedLines.panelOpening` (task 1).
- Produces: `EngineOptions.speakerCount?: number` (default 1), `EngineSentence.speaker?: number` (set only when `speakerCount > 1`), `Engine.upcomingSpeaker(): number`.

- [ ] **Step 1: Write the failing tests**

Add `speakerCount?: number` to the `harness` options and pass it to `createEngine`. Then:

```ts
it("test_panel_speakers_take_turns_by_question", async () => {
  const h = harness({ bank: bank(8), speakerCount: 2 });
  await runSession(h, 40);
  const opening = h.log.filter((s) => s.kind === "opening");
  const closing = h.log.filter((s) => s.kind === "closing");
  expect(opening.every((s) => s.speaker === 0)).toBe(true);
  expect(closing.every((s) => s.speaker === 0)).toBe(true);
  const asked = h.log.filter((s) => s.kind === "question");
  expect(asked.length).toBeGreaterThanOrEqual(4);
  asked.forEach((s, i) => expect(s.speaker).toBe(i % 2));
  for (const f of h.log.filter((s) => s.kind === "followup")) {
    const owner = asked.find((s) => s.questionId === f.questionId);
    expect(f.speaker).toBe(owner?.speaker);
  }
});

it("test_panel_opening_line_is_used_with_two_speakers", async () => {
  const h = harness({ speakerCount: 2 });
  const out = await h.send({ kind: "start" });
  expect(out.filter((s) => s.kind === "opening").map((s) => s.text).join(" ")).toBe(NEUTRAL_LINES.panelOpening);
});

it("test_silence_lines_come_from_the_current_questions_speaker", async () => {
  const h = harness({ speakerCount: 2, llm: createFakeLLM(["[NEXT]"]) });
  await h.send({ kind: "start" });
  await h.send({ kind: "answer", text: "A complete answer." }, 10); // [NEXT]: question 2, speaker 1
  const p = await h.send({ kind: "silence_prompt" }, 8);
  expect(p.map((s) => s.speaker)).toEqual([1]);
});

it("test_every_turn_has_one_speaker", async () => {
  const h = harness({ bank: bank(8), speakerCount: 2 });
  const turns: EngineSentence[][] = [await h.send({ kind: "start" })];
  for (let i = 0; i < 60 && !h.engine.isClosed(); i++) turns.push(await h.send({ kind: "answer", text: "I led the migration and it took three weeks." }, 40));
  for (const t of turns) expect(new Set(t.map((s) => s.speaker)).size).toBeLessThanOrEqual(1);
});

it("test_upcoming_speaker_is_the_next_questions_speaker", async () => {
  const h = harness({ bank: bank(8), speakerCount: 2 });
  expect(h.engine.upcomingSpeaker()).toBe(0);
  await h.send({ kind: "start" });
  for (let i = 0; i < 40 && !h.engine.isClosed(); i++) {
    const expected = h.engine.upcomingSpeaker();
    const out = await h.send({ kind: "answer", text: "I led the migration and it took three weeks." }, 40);
    const asked = out.find((s) => s.kind === "question");
    if (asked) expect(asked.speaker).toBe(expected);
  }
});

it("test_one_speaker_sentences_have_no_speaker_field", async () => {
  const h = harness({});
  const out = await h.send({ kind: "start" });
  for (const s of out) expect("speaker" in s).toBe(false);
  expect(h.engine.upcomingSpeaker()).toBe(0);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run server/src/interviewer/engine.test.ts -t "speaker|panel"`
Expected: FAIL (`speaker` undefined, `upcomingSpeaker` is not a function).

- [ ] **Step 3: Implement the rule in `engine.ts`**

`say()` computes the speaker from its `kind` and the current question, per spec section 4.2: opening and closing give 0; any other line gives `usedIds.indexOf(id) % speakerCount` for its own `questionId`, or for `currentId` when it has none (prompt lines); 0 when no question is open. Add the `speaker` key only when `speakerCount > 1`. `upcomingSpeaker()` returns `usedIds.length % speakerCount`. The `start` case uses `lines.panelOpening` when `speakerCount > 1`. `EngineState` and its version stay as they are.

- [ ] **Step 4: Run the tests and the full check**

Run: `npx vitest run server/src/interviewer/engine.test.ts && npm test && npm run typecheck && npm run lint`
Expected: PASS, including every existing engine test with its exact `toEqual` objects.

- [ ] **Step 5: Commit**

```bash
git add server/src/interviewer/engine.ts server/src/interviewer/engine.test.ts
git commit -m "Panel: engine gives every interviewer line a speaker, by bank question"
```

---

### Task 3: Session service: speaker count, voices, lines and turns

**Files:**
- Modify: `server/src/session.ts`
- Modify: `server/src/index.ts`
- Test: `server/src/session.test.ts`

**Interfaces:**
- Consumes: `listRooms(dir): Room[]` (`server/src/routes/rooms.ts`), task 1 fields, task 2 `speakerCount`, `EngineSentence.speaker`, `upcomingSpeaker()`.
- Produces: `SessionServiceOptions.roomsDir?: string`; `TurnLine` sentence variant `{ ...; speaker?: number }`; `Session.speakerCount` (2 for a panel room with at least two anchors, absent otherwise); `Turn.speaker` on interviewer turns of a panel session.

- [ ] **Step 1: Write the failing tests**

Use the existing `setup`, `create`, `turn` and `getSession` helpers. A recording TTS:

```ts
function recordingTTS() {
  const base = createFakeTTS();
  const said: Array<{ text: string; voice: string }> = [];
  const prepared: Array<{ text: string; voice: string }> = [];
  return {
    said, prepared,
    tts: {
      name: "recording",
      synthesize: (text: string, voice: string) => (said.push({ text, voice }), base.synthesize(text, voice)),
      prepare: async (text: string, voice: string) => void prepared.push({ text, voice }),
    },
  };
}
```

Tests:

```ts
it("test_panel_room_session_has_two_speakers", async () => {
  const { app } = setup();
  expect((await create(app, { roomId: "panel-room" })).speakerCount).toBe(2);
  expect((await create(app)).speakerCount).toBeUndefined();
  expect((await create(app, { roomId: "no-such-room" })).speakerCount).toBeUndefined();
});

it("test_panel_lines_and_turns_carry_the_speaker", async () => {
  const { app } = setup({ stt: createFakeSTT(["First answer with detail.", "Second.", "Third."]) });
  const s = await create(app, { roomId: "panel-room" });
  const start = await turn(app, s.id, { kind: "start" });
  expect(start.filter((l) => l.type === "sentence").every((l) => "speaker" in l && l.speaker === 0)).toBe(true);
  let second: TurnLine[] = [];
  for (let i = 0; i < 3; i++) second = await turn(app, s.id, { kind: "answer" }, true); // two follow-ups, then question 2
  const q2 = second.find((l) => l.type === "sentence" && l.kind === "question");
  expect(q2 && "speaker" in q2 ? q2.speaker : undefined).toBe(1);
  const turns = (await getSession(app, s.id)).turns.filter((t) => t.role === "interviewer");
  expect(turns.map((t) => t.speaker)).toEqual([0, 0, 0, 1]);
});

it("test_each_speaker_is_rendered_with_its_own_voice", async () => {
  const r = recordingTTS();
  const { app } = setup({ tts: r.tts, stt: createFakeSTT(["First answer with detail.", "Second.", "Third."]) });
  const s = await create(app, { roomId: "panel-room" });
  await turn(app, s.id, { kind: "start" });
  expect(r.said.every((c) => c.voice === NEUTRAL.voiceId)).toBe(true);
  expect(r.prepared.at(-1)?.voice).toBe(NEUTRAL.panelVoiceId); // question 2 belongs to speaker 1
  for (let i = 0; i < 3; i++) await turn(app, s.id, { kind: "answer" }, true);
  expect(r.said.at(-1)?.voice).toBe(NEUTRAL.panelVoiceId);
});

it("test_one_speaker_lines_have_no_speaker_field", async () => {
  const { app } = setup();
  const s = await create(app);
  const lines = await turn(app, s.id, { kind: "start" });
  for (const l of lines) expect("speaker" in l).toBe(false);
  expect((await getSession(app, s.id)).turns.every((t) => !("speaker" in t))).toBe(true);
});

it("test_session_without_speaker_count_resumes_as_one_speaker", async () => {
  // Create in the office, restart the app on the same folder (`make()`), run a turn: no speaker anywhere.
});

it("test_panel_room_with_one_anchor_has_one_speaker", async () => {
  // A temp rooms dir with a panel record holding one anchor, passed as `roomsDir`: speakerCount is undefined.
});
```

Fill in the last two with the same helpers; the comments state their assertions. Import `NEUTRAL` from `./interviewer/profiles.ts`.

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run server/src/session.test.ts -t "speaker|panel|voice"`
Expected: FAIL (`speakerCount` undefined for the panel room, no `speaker` on lines).

- [ ] **Step 3: Implement**

- `index.ts`: resolve `roomsDir` once (`opts.roomsDir ?? env.ROOMS_DIR ?? "./rooms"`) and pass it to both `roomsRoutes` and `createSessionService`.
- `session.ts` `create()`: look the room up with `listRooms(roomsDir)`; set `speakerCount: 2` only for `kind === "panel"` with two or more anchors.
- `buildEntry()`: pass `speakerCount: session.speakerCount ?? 1` to `createEngine`.
- A `voiceFor(profile, speaker = 0)` helper in `session.ts`: `speaker === 0 ? profile.voiceId : profile.panelVoiceId`. Use it in `synth` with the sentence's speaker and in the `prepare` call with `engine.upcomingSpeaker()`.
- Emit `speaker` on the sentence line and store it on the interviewer `Turn` only when the sentence has it.

- [ ] **Step 4: Check that the voice test can fail**

Temporarily change `voiceFor` to always return `profile.voiceId`. Run: `npx vitest run server/src/session.test.ts -t test_each_speaker_is_rendered_with_its_own_voice`
Expected: FAIL. Restore the line and run it again: PASS.

- [ ] **Step 5: Run the full check**

Run: `npm test && npm run typecheck && npm run lint`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add server/src/session.ts server/src/index.ts server/src/session.test.ts
git commit -m "Panel: sessions in the panel room have two speakers, each with its own voice"
```

---

### Task 4: Playback per speaker and the loop pass-through

**Files:**
- Modify: `app/src/api.ts` (sentence `TurnLine` gets `speaker?: number`)
- Modify: `app/src/audio/playback.ts`
- Modify: `app/src/session/loop.ts`
- Test: `app/src/audio/playback.test.ts`, `app/src/session/loop.test.ts`

**Interfaces:**
- Consumes: the sentence line's `speaker` (task 3).
- Produces: `PlaybackItem.speaker?: number`; `SentenceInfo.speaker?: number` in `onSentenceStart` events; `Playback.speakerOutput(speaker: number): AudioNode`; `Playback.currentSpeaker(): number | undefined`; `Playback.output` is `speakerOutput(0)`; the loop snapshot gets `interviewerSpeaker?: number`.

- [ ] **Step 1: Write the failing tests**

In `playback.test.ts`, give the fake context's `createGain` an id per node and make `FakeSource.connect(node)` record `node` as `connectedTo`. Then:

```ts
it("test_items_play_through_their_speakers_node", async () => {
  const t = setup();
  t.pb.enqueue({ turnIndex: 0, sentenceIndex: 0, text: "One.", url: "/a", speaker: 1 });
  await t.tick(); await t.tick();
  expect(t.sources[0]!.connectedTo).toBe(t.pb.speakerOutput(1));
  expect(t.pb.speakerOutput(1)).not.toBe(t.pb.output);
  expect(t.pb.currentSpeaker()).toBe(1);
});

it("test_items_without_a_speaker_use_the_first_node", async () => {
  const t = setup();
  t.pb.enqueue({ turnIndex: 0, sentenceIndex: 0, text: "One.", url: "/a" });
  await t.tick(); await t.tick();
  expect(t.sources[0]!.connectedTo).toBe(t.pb.output);
});

it("test_stop_silences_every_speaker", async () => {
  const t = setup();
  t.pb.enqueue({ turnIndex: 0, sentenceIndex: 0, text: "One.", url: "/a", speaker: 1 });
  t.pb.enqueue({ turnIndex: 0, sentenceIndex: 1, text: "Two.", url: "/b", speaker: 1 });
  await t.tick(); await t.tick();
  t.pb.stop();
  expect(t.sources.every((s) => !s.started || s.stopped)).toBe(true);
  expect(t.pb.isPlaying()).toBe(false);
  expect(t.pb.currentSpeaker()).toBeUndefined();
});

it("test_sentence_start_carries_the_speaker_for_spoken_items", async () => {
  const t = setup();
  const seen: Array<number | undefined> = [];
  t.pb.onSentenceStart((e) => void seen.push(e.speaker));
  t.pb.enqueue({ turnIndex: 0, sentenceIndex: 0, text: "Spoken.", speaker: 1 });
  await t.tick();
  expect(seen).toEqual([1]);
});
```

In `loop.test.ts`:

```ts
it("test_loop_passes_the_speaker_to_playback", async () => {
  const t = setup();
  t.loop.start();
  await tick();
  t.requests[0]!.stream.push({ type: "sentence", turnIndex: 0, sentenceIndex: 0, text: "Question two.", speaker: 1 } as TurnLine);
  t.requests[0]!.stream.push({ type: "audio", turnIndex: 0, sentenceIndex: 0, url: "/a/0.wav" });
  await tick();
  expect(t.pb.enqueued).toEqual([{ turnIndex: 0, sentenceIndex: 0, text: "Question two.", url: "/a/0.wav", speaker: 1 }]);
});
```

The existing `test_barge_in_stops_playback` already proves that a line without `speaker` gives an item without the key.

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run app/src/audio/playback.test.ts app/src/session/loop.test.ts`
Expected: FAIL (`speakerOutput` is not a function, `speaker` missing from the enqueued item).

- [ ] **Step 3: Implement**

Playback: one `GainNode` per speaker, made on first use, each connected to the destination (`opts.destination ?? ctx.destination`) and to the existing analyser; each buffer source connects to its item's speaker node (`speaker ?? 0`); `stop()` already stops every source and clears the queue, so only check it covers queued items of any speaker. The loop copies `speaker` into the item (held and unheld paths) only when the line has it, and sets `interviewerSpeaker` in the snapshot from `onSentenceStart`.

- [ ] **Step 4: Run the tests and the full check**

Run: `npx vitest run app/src/audio/playback.test.ts app/src/session/loop.test.ts && npm test && npm run typecheck && npm run lint`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src/api.ts app/src/audio/playback.ts app/src/audio/playback.test.ts app/src/session/loop.ts app/src/session/loop.test.ts
git commit -m "Panel: playback routes each speaker through its own output node"
```

---

### Task 5: Room screen: one spatial voice and marker per speaker, labelled captions

**Files:**
- Create: `app/src/room/speakers.ts`
- Create: `app/src/room/speakers.test.ts`
- Modify: `app/src/room/RoomView.ts`
- Modify: `app/src/screens/Room.tsx`
- Notes: `docs/phase-3-notes.md`

**Interfaces:**
- Consumes: `Playback.speakerOutput`, `Playback.currentSpeaker`, snapshot `interviewerSpeaker` (task 4); `Session.speakerCount` (task 1).
- Produces: `speakerAnchors(room: Room, speakerCount: number): Array<[number, number, number]>`; `speakerLabel(speaker: number | undefined): string`; `markerLevels(level: number, active: number | undefined, count: number): number[]`; `RoomView.setMarkerLevel(level: number, speaker?: number): void`; `window.__room.voice()` returns one debug entry per speaker (an array) in debug mode.

- [ ] **Step 1: Run `unslop` before building**

Run the repo's unslop skill (`.claude/skills/unslop/` if present, otherwise `super-unslop:unslop`) on the room screen with this change in mind: one more caption label and a second marker. Write its constraints at the top of a new "Panel room" section in `docs/phase-3-notes.md`.

- [ ] **Step 2: Write the failing tests**

```ts
it("test_speaker_anchors_follow_the_room_order", () => {
  const room = { interviewerAnchors: [{ position: [-0.8, 1.2, -2], label: "L" }, { position: [0.8, 1.2, -2], label: "R" }] } as Room;
  expect(speakerAnchors(room, 2)).toEqual([[-0.8, 1.2, -2], [0.8, 1.2, -2]]);
  expect(speakerAnchors(room, 1)).toEqual([[-0.8, 1.2, -2]]);
  expect(speakerAnchors({ interviewerAnchors: [] } as unknown as Room, 2)).toEqual([]);
});

it("test_speaker_label", () => {
  expect(speakerLabel(undefined)).toBe("Interviewer");
  expect(speakerLabel(0)).toBe("Interviewer 1");
  expect(speakerLabel(1)).toBe("Interviewer 2");
});

it("test_only_the_active_marker_gets_the_level", () => {
  expect(markerLevels(0.7, 1, 2)).toEqual([0, 0.7]);
  expect(markerLevels(0.7, undefined, 2)).toEqual([0.7, 0]);
  expect(markerLevels(0.7, 0, 1)).toEqual([0.7]);
});
```

- [ ] **Step 3: Run them to see them fail**

Run: `npx vitest run app/src/room/speakers.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 4: Implement**

`speakers.ts` holds the three pure functions. `RoomView` makes one marker per anchor up to the speaker count it is given (a new optional `speakerCount` in its options, default 1) and `setMarkerLevel(level, speaker)` applies `markerLevels`. `Room.tsx` reads `speakerCount` from the session it already loads, creates one `createSpatialVoice` per entry of `speakerAnchors` with `playback.speakerOutput(k)` while the room shows, disposes all of them when it does not, feeds `markerLevels` from `playback.level()` and `playback.currentSpeaker()`, and prefixes the interviewer caption with `speakerLabel(snap.interviewerSpeaker)` plus a colon only when the session has `speakerCount > 1`.

- [ ] **Step 5: Run the tests and the full check**

Run: `npx vitest run app/src/room/speakers.test.ts && npm test && npm run typecheck && npm run lint`
Expected: PASS.

- [ ] **Step 6: Check in the browser pane (Chrome)**

Start the services and the app (`npm run services`, then `npm run dev` with `APP_PORT` and `PORT` set to ports no other worktree uses; check with `lsof -i :<port>`). Front the tab and set a 1440 by 900 viewport. Start a panel session at `/?debug=1` with the public sample splat (`?splat=` as in `docs/phase-3-notes.md`). Expected, and written into `docs/phase-3-notes.md`:
- `window.__room.voice()` returns two entries whose panner positions equal the two anchors (AC-22 by numbers), and turning the view moves each azimuth as in the phase 3 table.
- The caption reads "Interviewer 1: ..." for question 1 and "Interviewer 2: ..." for question 2.
- Flat-backdrop pass (Review Focus 5): reload with the splat path broken; the notice shows, captions keep their labels, and the second question is audibly the second voice (by the audio file in the session folder if no one listens).

- [ ] **Step 7: Run `unslop` again and record Safari**

Run the audit on the finished screen, write findings and fixes in the same notes section. Safari: run it if remote automation is on; otherwise write "Safari: not verified" in the notes.

- [ ] **Step 8: Commit**

```bash
git add app/src/room/speakers.ts app/src/room/speakers.test.ts app/src/room/RoomView.ts app/src/screens/Room.tsx docs/phase-3-notes.md
git commit -m "Panel: one spatial voice and marker per interviewer, captions name the speaker"
```

---

### Task 6: Report labels and the setup card

**Files:**
- Modify: `app/src/screens/reportView.ts`, `app/src/screens/Report.tsx`
- Modify: `app/src/screens/Setup.tsx`
- Test: `app/src/screens/reportView.test.ts`

**Interfaces:**
- Consumes: `Turn.speaker` (task 3), `speakerLabel` (task 5), `Room.description` (task 1).
- Produces: `speaker(t: Pick<Turn, "role" | "speaker">): string`.

- [ ] **Step 1: Write the failing tests**

```ts
it("test_panel_turns_are_labelled_by_speaker", () => {
  expect(speaker({ role: "interviewer", speaker: 1 })).toBe("Interviewer 2");
  expect(speaker({ role: "interviewer" })).toBe("Interviewer");
  expect(speaker({ role: "candidate" })).toBe("You");
});

it("test_markdown_names_the_panel_speaker", () => {
  const panel: Session = { ...session, speakerCount: 2, turns: [{ ...session.turns[0]!, speaker: 1 }, ...session.turns.slice(1)] };
  expect(transcriptMarkdown(panel, report)).toContain("**Interviewer 2, turn 0:** Tell me about a project.");
  expect(transcriptMarkdown(session, report)).toContain("**Interviewer, turn 0:**");
});
```

Use the file's existing `session` and `report` fixtures and the current `transcriptMarkdown` signature.

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run app/src/screens/reportView.test.ts`
Expected: FAIL ("Interviewer" where "Interviewer 2" is expected).

- [ ] **Step 3: Implement**

`speaker()` returns `speakerLabel(t.speaker)` for interviewer turns. `Report.tsx` already calls `speaker(turn)` in the quote line and the transcript, so it needs only the wider argument type. `Setup.tsx`: the fallback panel description becomes "A long table, two interviewers."; the cards already render `description` when present, and `listRooms` in `api.ts` already maps it.

- [ ] **Step 4: Run the tests and the full check**

Run: `npx vitest run app/src/screens/reportView.test.ts && npm test && npm run typecheck && npm run lint`
Expected: PASS.

- [ ] **Step 5: Check in the browser pane and run `unslop`**

Open the report of the task 5 panel session: transcript lines and quote lines say "Interviewer 1" or "Interviewer 2"; the export file contains the same labels. The setup screen's panel card reads "A long table, two interviewers." Run the unslop audit on both screens and note it in `docs/phase-3-notes.md`. Safari as in task 5 step 7.

- [ ] **Step 6: Commit**

```bash
git add app/src/screens/reportView.ts app/src/screens/reportView.test.ts app/src/screens/Report.tsx app/src/screens/Setup.tsx docs/phase-3-notes.md
git commit -m "Panel: report, export and setup card name the two interviewers"
```

---

### Task 7: Headless panel run, results and the pull request

**Files:**
- Modify: `scripts/e2e-fake-mic.mjs`
- Modify: `docs/phase-3-notes.md`, `docs/implementation-plan.md`, `docs/acceptance-results.md`

**Interfaces:**
- Consumes: everything above. `--room <id>` clicks `input[name=room][value=<id>]` on the setup screen before Start (`Setup.tsx` sets `value={r.id}`).

- [ ] **Step 1: Add the option**

Add `const ROOM = arg("room", "")` and, when set, click the matching radio before Start. Print the chosen room id in the run's summary.

- [ ] **Step 2: Run a 5-minute panel session with Kokoro**

Check `uptime` first. Run: `node scripts/e2e-fake-mic.mjs --app http://localhost:<APP_PORT> --room panel-room --minutes 5 --answers 8`
Expected: the run ends normally and prints the session id.

- [ ] **Step 3: Read the session log against AC-20 and AC-21**

In `sessions/<id>/session.json`: `speakerCount` is 2; interviewer turns carry `speaker`; all turns of one `questionId` share a speaker; consecutive questions alternate; at least two questions were asked. Compare `ttsFirstAudioMs` for speaker 0 and speaker 1 turns. Run `npx tsx scripts/verify-report.ts <id>` and expect every quote verified. Rerun the same script without `--room` and confirm the office session has no `speaker` anywhere (AC-24).

- [ ] **Step 4: Record results and tick the plan**

Add the numbers, session ids and load averages to `docs/phase-3-notes.md` and AC-20 to AC-24 rows to `docs/acceptance-results.md`. In `docs/implementation-plan.md` task 3.5, tick "Panel room: two interviewer voices alternate" with a note that the room itself is still a placeholder; leave the Marble generation and video-call boxes open with their reasons.

- [ ] **Step 5: Commit, push and open a draft pull request**

```bash
git add scripts/e2e-fake-mic.mjs docs/
git commit -m "Panel: headless run, results and plan ticks"
git push -u origin build/panel-room
gh pr create --draft --base <the branch this was cut from> --title "Panel room: two interviewers who take turns"
```

The body lists what was verified and how, what was not (Safari, headphones, a real Marble panel room), "My calls" and "Needs Nick". Do not merge it.
