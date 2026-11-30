// Panel sessions: which anchor, label and marker level belongs to which interviewer.
import type { Room } from "../../../shared/types.ts";

type V3 = [number, number, number];

/** Anchor position per speaker, in the room's anchor order. Fewer anchors than speakers gives fewer entries. */
export function speakerAnchors(room: Room, speakerCount: number): V3[] {
  return room.interviewerAnchors.slice(0, Math.max(0, speakerCount)).map((a) => a.position);
}

/** "Interviewer" in a one-interviewer session, "Interviewer 1" or "Interviewer 2" in a panel. */
export function speakerLabel(speaker: number | undefined): string {
  return speaker === undefined ? "Interviewer" : `Interviewer ${speaker + 1}`;
}

/** The voice level goes to the speaking interviewer's marker only; the others rest. */
export function markerLevels(level: number, active: number | undefined, count: number): number[] {
  const on = active ?? 0;
  return Array.from({ length: count }, (_, i) => (i === on ? level : 0));
}
