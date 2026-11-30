import { describe, expect, it } from "vitest";
import { NEUTRAL, PROFILES, linesFor } from "../server/src/interviewer/profiles.ts";
import { prerenderJobs } from "./prerender-jobs.ts";

describe("prerender jobs", () => {
  it("test_second_interviewer_lines_are_rendered_in_the_panel_voice", () => {
    const jobs = prerenderJobs(PROFILES);
    const lines = linesFor(NEUTRAL);
    const has = (voiceId: string, text: string) => jobs.some((j) => j.voiceId === voiceId && j.text === text);
    expect(has(NEUTRAL.voiceId, lines.opening)).toBe(true);
    expect(has(NEUTRAL.voiceId, lines.panelOpening)).toBe(true);
    expect(has(NEUTRAL.panelVoiceId, lines.silencePrompt)).toBe(true);
    expect(has(NEUTRAL.panelVoiceId, lines.offerNext)).toBe(true);
    // Opening and closing belong to the first interviewer only.
    expect(has(NEUTRAL.panelVoiceId, lines.closing)).toBe(false);
    expect(new Set(jobs.map((j) => `${j.voiceId}|${j.text}`)).size).toBe(jobs.length);
  });
});
