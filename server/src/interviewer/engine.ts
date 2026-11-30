import { readFileSync } from "node:fs";
import type { InterviewerProfile, Question, QuestionBank, Turn } from "../../../shared/types.ts";
import type { ChatMessage, LLMProvider } from "../providers/llm/types.ts";
import { linesFor } from "./profiles.ts";
import { SentenceSplitter, splitSentences } from "./sentences.ts";

export type EngineEvent =
  | { kind: "start" }
  | { kind: "answer"; text: string }
  | { kind: "silence_prompt" }
  | { kind: "silence_offer_next" };

/** `speaker` is set only in a panel session (speakerCount above 1): 0 or 1, by bank question. */
export type EngineSentence = { text: string; kind: Turn["kind"]; questionId?: string; speaker?: number };

export type EngineOptions = {
  bank: QuestionBank;
  profile: InterviewerProfile;
  targetDurationSec: number;
  roleContext?: string;
  llm: LLMProvider;
  /** Milliseconds since the session started. */
  now: () => number;
  /** Interviewers taking turns by bank question. Default 1. */
  speakerCount?: number;
};

export type Engine = {
  next(event: EngineEvent, o?: { signal?: AbortSignal }): AsyncIterable<EngineSentence>;
  /** What was actually spoken in the last next() call, so the LLM sees the real transcript. */
  commit(spokenText: string, interrupted?: boolean): void;
  state(): object;
  restore(state: object): void;
  isClosed(): boolean;
  /** Text of the bank question that would be asked next, so its audio can be rendered ahead. */
  upcomingQuestion(): string | undefined;
  /**
   * The start of the messages the next follow-up will send (system prompt and the conversation so far),
   * so the model can evaluate them while the candidate answers. Undefined when no question is open.
   */
  warmMessages(): ChatMessage[] | undefined;
  /** The interviewer who will ask the question upcomingQuestion() names. Always 0 with one interviewer. */
  upcomingSpeaker(): number;
};

/** The closing line is delivered at a turn boundary once this much of the target is left. */
export const CLOSING_LEAD_SEC = 60;
/** Reply token the model uses when no follow-up is needed. */
export const NEXT_TOKEN = "[NEXT]";
/** At most this many sentences are spoken for one follow-up. */
export const MAX_FOLLOWUP_SENTENCES = 2;
/** Fewer than this many questions would not fit a session, so pacing assumes at least this many. */
export const MIN_QUESTIONS_PER_SESSION = 4;
const TRANSCRIPT_WINDOW = 12;

type Entry = { role: "interviewer" | "candidate"; text: string; kind?: Turn["kind"]; interrupted?: boolean };

type EngineState = {
  version: 1;
  started: boolean;
  closed: boolean;
  usedIds: string[];
  currentId: string | null;
  followUps: number;
  hintIdx: number;
  questionStartMs: number;
  transcript: Entry[];
  lastTurnStart: number;
  /** True after the offer to move on was spoken and before the candidate replied. */
  awaitingOffer: boolean;
};

const PROMPT_TEMPLATE = readFileSync(new URL("./prompt.md", import.meta.url), "utf8");

export function buildSystemPrompt(a: { profile: InterviewerProfile; question: Question; roleContext?: string }): string {
  const setup = a.roleContext?.trim()
    ? `Setup notes from the candidate (the only facts you may rely on):\n${a.roleContext.trim()}\n\n`
    : "";
  const dns = a.question.doNotSay.filter((l) => l.trim());
  const doNotSay = dns.length
    ? `You must never say, quote, or hint at any of these lines:\n${dns.map((l) => `- ${l.trim()}`).join("\n")}\n`
    : "";
  return PROMPT_TEMPLATE.replace("{{persona}}", a.profile.persona)
    .replace("{{question}}", a.question.text)
    .replace("{{setup}}", setup)
    .replace("{{doNotSay}}", doNotSay)
    .trim();
}

const AGREE_CORE = new Set(["yes", "yeah", "yep", "yup", "sure", "okay", "ok", "next", "skip", "alright", "fine"]);
const AGREE_PADDING = new Set([
  "please", "thanks", "thank", "you", "move", "on", "to", "the", "question", "one", "it", "lets", "let", "s", "go",
  "ahead", "we", "can", "that", "sounds", "good", "and", "then", "now", "moving", "onward",
]);

/** True when the whole reply is only an agreement to move on, such as "yes", "sure, next" or "let's move on". */
export function isAgreement(text: string): boolean {
  const words = text
    .toLowerCase()
    .replace(/[^a-z\s']/g, " ")
    .replace(/'/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0 || words.length > 6) return false;
  if (!words.every((w) => AGREE_CORE.has(w) || AGREE_PADDING.has(w))) return false;
  const joined = ` ${words.join(" ")} `;
  return words.some((w) => AGREE_CORE.has(w)) || joined.includes(" move on ");
}

function oneLine(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

/** Speech rules the prompt asks for, enforced again on the output. */
function sanitize(sentence: string): string {
  return sentence.replace(/!/g, ".").replace(/[—–]/g, ", ").replace(/\s+/g, " ").trim();
}

export function createEngine(opts: EngineOptions): Engine {
  const { bank, profile, llm, now } = opts;
  const lines = linesFor(profile);
  const speakers = Math.max(1, Math.floor(opts.speakerCount ?? 1));
  const byId = new Map(bank.questions.map((qn) => [qn.id, qn]));
  const closeAtMs = Math.max(0, opts.targetDurationSec - CLOSING_LEAD_SEC) * 1000;
  // Time one question may take before follow-ups stop, so the bank questions fit the session.
  const questionBudgetMs = closeAtMs / MIN_QUESTIONS_PER_SESSION;

  let st: EngineState = fresh();

  function fresh(): EngineState {
    return {
      version: 1,
      started: false,
      closed: false,
      usedIds: [],
      currentId: null,
      followUps: 0,
      hintIdx: 0,
      questionStartMs: 0,
      transcript: [],
      lastTurnStart: 0,
      awaitingOffer: false,
    };
  }

  const current = (): Question | undefined => (st.currentId ? byId.get(st.currentId) : undefined);

  /** Opening and closing belong to the first interviewer; every other line to whoever asked its question. */
  function speakerOf(kind: Turn["kind"], questionId?: string): number {
    if (kind === "opening" || kind === "closing") return 0;
    const id = questionId ?? st.currentId;
    const n = id ? st.usedIds.indexOf(id) : -1;
    return n < 0 ? 0 : n % speakers;
  }

  function say(text: string, kind: Turn["kind"], questionId?: string): EngineSentence {
    st.transcript.push({ role: "interviewer", text, kind });
    const out: EngineSentence = questionId ? { text, kind, questionId } : { text, kind };
    if (speakers > 1) out.speaker = speakerOf(kind, questionId);
    return out;
  }

  function timeUp(): boolean {
    return now() >= closeAtMs;
  }

  function pickNext(): Question | undefined {
    const used = new Set(st.usedIds);
    const counts = new Map<string, number>();
    for (const id of st.usedIds) for (const tag of byId.get(id)?.tags ?? []) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    let best: Question | undefined;
    let bestScore = Infinity;
    for (const qn of bank.questions) {
      if (used.has(qn.id)) continue;
      const score = qn.tags.length ? qn.tags.reduce((n, t) => n + (counts.get(t) ?? 0), 0) / qn.tags.length : 0;
      if (score < bestScore) {
        best = qn;
        bestScore = score;
      }
    }
    return best;
  }

  async function* closing(): AsyncGenerator<EngineSentence> {
    st.closed = true;
    for (const s of splitSentences(lines.closing)) yield say(s, "closing");
  }

  /** Move to the next bank question, or close when time is up or the bank is empty. */
  async function* askNext(): AsyncGenerator<EngineSentence> {
    const qn = timeUp() ? undefined : pickNext();
    if (!qn) {
      yield* closing();
      return;
    }
    st.usedIds.push(qn.id);
    st.currentId = qn.id;
    st.followUps = 0;
    st.hintIdx = 0;
    st.questionStartMs = now();
    yield say(qn.text, "question", qn.id);
  }

  function renderConversation(): string {
    const recent = st.transcript.slice(-TRANSCRIPT_WINDOW);
    const rendered: string[] = [];
    let prev: Entry["role"] | null = null;
    for (const e of recent) {
      const label = e.role === "interviewer" ? "Interviewer" : "Candidate";
      if (prev === e.role && rendered.length) rendered[rendered.length - 1] += ` ${oneLine(e.text)}`;
      else rendered.push(`${label}: ${oneLine(e.text)}`);
      prev = e.role;
    }
    return ["Conversation so far:", rendered.join("\n")].join("\n");
  }

  function systemFor(qn: Question): ChatMessage {
    return { role: "system", content: buildSystemPrompt({ profile, question: qn, roleContext: opts.roleContext }) };
  }

  function renderUserMessage(remaining: number): string {
    return [
      renderConversation(),
      "",
      `The candidate has just finished answering. You may ask up to ${remaining} more follow-up question(s) on this topic.`,
      "Reply with one short follow-up in one or two sentences. It must quote or paraphrase a specific thing the candidate just said.",
      `If the answer was already complete and specific, reply with exactly ${NEXT_TOKEN} and nothing else.`,
      "Say only the words to be spoken aloud.",
    ].join("\n");
  }

  /** Streams a follow-up from the LLM. `res.skip` is set when the model asked to move on. */
  async function* llmFollowUp(qn: Question, signal: AbortSignal | undefined, res: { spoke: number; skip: boolean }) {
    const messages: ChatMessage[] = [
      systemFor(qn),
      { role: "user", content: renderUserMessage(profile.maxFollowUpsPerQuestion - st.followUps) },
    ];
    const splitter = new SentenceSplitter();
    let head = "";
    let decided = false;
    const emit = function* (parts: string[]): Generator<EngineSentence> {
      for (const raw of parts) {
        const text = sanitize(raw);
        if (!text || res.spoke >= MAX_FOLLOWUP_SENTENCES) continue;
        res.spoke += 1;
        yield say(text, "followup", qn.id);
      }
    };
    const feed = function* (chunk: string): Generator<EngineSentence> {
      if (!decided) {
        head += chunk;
        if (head.trimStart().length < NEXT_TOKEN.length && !/\n/.test(head)) return;
        decided = true;
        if (head.trimStart().startsWith(NEXT_TOKEN)) {
          res.skip = true;
          return;
        }
        chunk = head;
      }
      yield* emit(splitter.push(chunk));
    };
    for await (const chunk of llm.stream(messages, { signal })) {
      if (signal?.aborted) return;
      yield* feed(chunk);
      if (res.skip || res.spoke >= MAX_FOLLOWUP_SENTENCES) return;
    }
    if (signal?.aborted) return;
    if (!decided) {
      decided = true;
      if (head.trimStart().startsWith(NEXT_TOKEN)) {
        res.skip = true;
        return;
      }
      yield* emit(splitter.push(head));
    }
    yield* emit(splitter.flush());
  }

  async function* answer(text: string, signal?: AbortSignal): AsyncGenerator<EngineSentence> {
    st.transcript.push({ role: "candidate", text: oneLine(text), kind: "answer" });
    const offered = st.awaitingOffer;
    st.awaitingOffer = false;
    if (offered && isAgreement(text)) {
      yield* askNext();
      return;
    }
    const qn = current();
    if (!qn) {
      yield* askNext();
      return;
    }
    if (timeUp()) {
      yield* closing();
      return;
    }
    const withinBudget = now() - st.questionStartMs < questionBudgetMs;
    if (st.followUps < profile.maxFollowUpsPerQuestion && withinBudget) {
      const res = { spoke: 0, skip: false };
      try {
        for await (const s of llmFollowUp(qn, signal, res)) yield s;
      } catch {
        // fall through to the hint or the next question
      }
      if (signal?.aborted) return;
      if (res.spoke > 0) {
        st.followUps += 1;
        return;
      }
      if (!res.skip) {
        // The model failed or said nothing: use the bank's own hint, if any is left.
        const hint = qn.followUpHints[st.hintIdx]?.trim();
        if (hint) {
          st.hintIdx += 1;
          st.followUps += 1;
          for (const s of splitSentences(hint)) yield say(sanitize(s), "followup", qn.id);
          return;
        }
      }
    }
    yield* askNext();
  }

  async function* run(event: EngineEvent, signal?: AbortSignal): AsyncGenerator<EngineSentence> {
    if (st.closed || signal?.aborted) return;
    st.lastTurnStart = st.transcript.length;
    switch (event.kind) {
      case "start":
        if (st.started) return;
        st.started = true;
        for (const s of splitSentences(speakers > 1 ? lines.panelOpening : lines.opening)) yield say(s, "opening");
        yield* askNext();
        return;
      case "answer":
        st.started = true;
        yield* answer(event.text, signal);
        return;
      case "silence_prompt":
      case "silence_offer_next":
        if (st.awaitingOffer) {
          // The offer got no reply: move on without asking again.
          st.awaitingOffer = false;
          yield* askNext();
          return;
        }
        if (event.kind === "silence_prompt") {
          for (const s of splitSentences(lines.silencePrompt)) yield say(s, "prompt");
          return;
        }
        if (timeUp()) {
          yield* closing();
          return;
        }
        st.awaitingOffer = true;
        for (const s of splitSentences(lines.offerNext)) yield say(s, "prompt");
        return;
    }
  }

  return {
    next: (event, o) => run(event, o?.signal),
    upcomingQuestion: () => (st.closed ? undefined : pickNext()?.text),
    upcomingSpeaker: () => st.usedIds.length % speakers,
    warmMessages() {
      const qn = st.closed ? undefined : current();
      if (!qn) return undefined;
      // The window drops the oldest line once the next answer is added, which would break the shared
      // prefix, so only warm while the transcript fits in it with room for that answer.
      if (st.transcript.length >= TRANSCRIPT_WINDOW) return [systemFor(qn)];
      return [systemFor(qn), { role: "user", content: renderConversation() }];
    },
    commit(spokenText, interrupted) {
      const text = oneLine(spokenText);
      const kept = st.transcript.slice(0, st.lastTurnStart);
      const last = st.transcript[st.transcript.length - 1];
      if (st.transcript.length > st.lastTurnStart && last?.role === "interviewer") {
        st.transcript = kept;
        if (text) st.transcript.push({ role: "interviewer", text, kind: last.kind, ...(interrupted ? { interrupted: true } : {}) });
      }
    },
    state: () => JSON.parse(JSON.stringify(st)) as EngineState,
    restore(state) {
      const s = state as Partial<EngineState>;
      if (s.version !== 1 || !Array.isArray(s.usedIds) || !Array.isArray(s.transcript)) throw new Error("Unusable engine state");
      st = { ...fresh(), ...(JSON.parse(JSON.stringify(s)) as EngineState) };
    },
    isClosed: () => st.closed,
  };
}
