// Which fixed lines get rendered ahead, in which voice. The first interviewer says every fixed line,
// including the panel opening; the second interviewer of a panel says only the silence lines.
import type { InterviewerProfile } from "../shared/types.ts";
import { linesFor } from "../server/src/interviewer/profiles.ts";
import { fixedLineTexts } from "../server/src/providers/tts/cache.ts";

export type PrerenderJob = { profileId: string; voiceId: string; text: string };

export function prerenderJobs(profiles: InterviewerProfile[]): PrerenderJob[] {
  const jobs: PrerenderJob[] = [];
  const seen = new Set<string>();
  const add = (profileId: string, voiceId: string, text: string) => {
    const key = `${voiceId}|${text}`;
    if (seen.has(key)) return;
    seen.add(key);
    jobs.push({ profileId, voiceId, text });
  };
  for (const p of profiles) {
    const lines = linesFor(p);
    for (const text of fixedLineTexts(lines)) add(p.id, p.voiceId, text);
    add(p.id, p.voiceId, lines.panelOpening);
    add(p.id, p.panelVoiceId, lines.silencePrompt);
    add(p.id, p.panelVoiceId, lines.offerNext);
  }
  return jobs;
}
