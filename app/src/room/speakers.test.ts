import { describe, expect, it } from "vitest";
import type { Room } from "../../../shared/types.ts";
import { markerLevels, speakerAnchors, speakerLabel } from "./speakers.ts";

describe("panel speakers", () => {
  it("test_speaker_anchors_follow_the_room_order", () => {
    const room = {
      interviewerAnchors: [
        { position: [-0.8, 1.2, -2], label: "L" },
        { position: [0.8, 1.2, -2], label: "R" },
      ],
    } as Room;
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
});
