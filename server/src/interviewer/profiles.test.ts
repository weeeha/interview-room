import { describe, expect, it } from "vitest";
import { PROFILES, linesFor } from "./profiles.ts";

describe("interviewer profiles", () => {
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
});
