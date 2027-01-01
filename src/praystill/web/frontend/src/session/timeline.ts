import { type ExamenStep, type Line, type Passage, type Voice, guides } from "../content";

export type BellName = "Bowl" | "Chapel" | "Handbell";
/** `guided` runs to the end by itself; `own` waits after each step for the person. */
export type Pace = "guided" | "own";
export type Settings = { minutes: number; bell: BellName; every: number };

/**
 * One thing that happens in a prayer. `step` is the part of the prayer it belongs to, and `move`
 * marks a stretch: the line that asks for it and the time to do it.
 */
export type Cue = { step: string; move?: boolean } & (
  | { kind: "bell" }
  | { kind: "say"; line: Line }
  | { kind: "read"; passage: Passage; gap: number }
  // A silence takes a share of the time left over, or a fixed number of seconds. With `upTo`,
  // its share stops at that many seconds and the other silences take the rest.
  // `short` is what the mock plays instead. `bells` lets the interval bell ring in it.
  | {
      kind: "silence";
      share?: number;
      secs?: number;
      upTo?: number;
      short: number;
      bells?: boolean;
    }
);
export type Placed = Cue & { start: number; dur: number };
export type Sound = { start: number } & (
  | { bell: true }
  | { clip: string; at: number; dur: number }
);
export type Timeline = { cues: Placed[]; sounds: Sound[]; total: number };

const BREATH = 1; // after anything spoken

const bell = (step: string): Cue => ({ step, kind: "bell" });
const say = (step: string, line: Line): Cue => ({ step, kind: "say", line });
const quiet = (step: string, share: number, short: number, bells = false): Cue => ({
  step,
  kind: "silence",
  share,
  short,
  bells,
});

/** Four readings of one recording. The pauses grow, and the last silence is the longest. */
export const lectio = (passage: Passage, voice: Voice = "male"): Cue[] => {
  const guide = guides[voice];
  const read = (step: string, gap: number): Cue => ({ step, kind: "read", passage, gap });
  return [
    bell("Read"),
    say("Read", guide.read),
    read("Read", 1),
    quiet("Read", 1, 4),
    say("Meditate", guide.meditate),
    read("Meditate", 1.5),
    quiet("Meditate", 1, 9),
    say("Pray", guide.pray),
    read("Pray", 1.5),
    quiet("Pray", 1, 8),
    say("Contemplate", guide.contemplate),
    read("Contemplate", 2.2),
    quiet("Contemplate", 3.5, 16, true),
    bell("Close"),
    say("Close", guide.amen),
  ];
};

/** Where contemplative prayer reads its passage: not at all, before the word, after it, or both. */
export type Scripture = "none" | "begin" | "end" | "both";

/** The passage is read once, then a few seconds of quiet let it settle. */
const scripture = (step: string, passage: Passage): Cue[] => [
  { step, kind: "read", passage, gap: 1 },
  { step, kind: "silence", secs: 5, short: 2 },
];

export const oneWord = (
  voice: Voice = "male",
  passage: Passage | null = null,
  at: Scripture = "none",
  guide = guides[voice],
): Cue[] => [
  bell("Begin"),
  ...(passage && (at === "begin" || at === "both") ? scripture("Open", passage) : []),
  say("Begin", guide.word),
  quiet("Rest", 1, 16, true),
  bell("Return"),
  say("Return", guide.return),
  // Two minutes, or half the silence in a prayer too short for that.
  { step: "Return", kind: "silence", share: 1, upTo: 120, short: 5 },
  ...(passage && (at === "end" || at === "both") ? scripture("Close", passage) : []),
  say("Return", guide.amen),
];

const STRETCH = 10; // seconds to do a stretch, after it is described
/** Each step of the examen can open with a gentle stretch or a posture for prayer. */
const stretch = (on: boolean, step: ExamenStep, voice: Voice): Cue[] =>
  on
    ? [
        { ...say(step, guides[voice][`move-${step}`]), move: true },
        { step, kind: "silence", secs: STRETCH, short: 4, move: true },
      ]
    : [];

export const examen = (voice: Voice = "male", stretches = false, guide = guides[voice]): Cue[] => [
  { ...bell("still"), move: stretches },
  ...stretch(stretches, "still", voice),
  say("still", guide["examen-still"]),
  quiet("still", 1, 5),
  ...stretch(stretches, "thanks", voice),
  say("thanks", guide["examen-thanks"]),
  quiet("thanks", 1.5, 7),
  ...stretch(stretches, "walk", voice),
  say("walk", guide["examen-walk"]),
  { step: "walk", kind: "silence", secs: 3, short: 1 },
  say("morning", guide.morning),
  quiet("morning", 1, 5),
  say("midday", guide.midday),
  quiet("midday", 1, 5),
  say("evening", guide.evening),
  quiet("evening", 1, 7),
  ...stretch(stretches, "talk", voice),
  say("talk", guide["examen-talk"]),
  quiet("talk", 2, 8),
  ...stretch(stretches, "ahead", voice),
  say("ahead", guide["examen-ahead"]),
  quiet("ahead", 1, 6),
  say("night", guide.amen),
  bell("night"),
];

/** The examen at the person's own pace: one line a step, then the player waits in the pause. */
export const examenAtOwnPace = (
  voice: Voice = "male",
  stretches = false,
  guide = guides[voice],
): Cue[] => {
  const wait = (step: string): Cue => ({ step, kind: "silence", secs: 4, short: 4 });
  return [
    { ...bell("still"), move: stretches },
    ...stretch(stretches, "still", voice),
    say("still", guide["examen-still"]),
    wait("still"),
    ...stretch(stretches, "thanks", voice),
    say("thanks", guide["examen-thanks"]),
    wait("thanks"),
    ...stretch(stretches, "walk", voice),
    say("walk", guide["examen-walk"]),
    wait("walk"),
    ...stretch(stretches, "talk", voice),
    say("talk", guide["examen-talk"]),
    wait("talk"),
    ...stretch(stretches, "ahead", voice),
    say("ahead", guide["examen-ahead"]),
    wait("ahead"),
    say("night", guide.amen),
    bell("night"),
  ];
};

const phrasesOf = (cue: Extract<Cue, { kind: "read" }>) => {
  let t = 0;
  return cue.passage.phrases.map((p) => {
    const start = t;
    t += p.dur + cue.gap;
    return { ...p, start };
  });
};
const readingLength = (cue: Extract<Cue, { kind: "read" }>) =>
  cue.passage.phrases.reduce((sum, p) => sum + p.dur + cue.gap, 0) - cue.gap;

/** How many phrases have begun, this long into a reading. */
export const phrasesBegun = (cue: Extract<Cue, { kind: "read" }>, into: number) =>
  phrasesOf(cue).filter((p) => p.start <= into).length;

/**
 * Lays a prayer out in time. Spoken parts keep their recorded length and silence shares the rest,
 * so one set of recordings fits any length. `short` shrinks the silences for the mock.
 */
export function layOut(cues: Cue[], settings: Settings, short = false): Timeline {
  const fixed = (c: Cue) => {
    if (c.kind === "bell") return short ? 3 : 6;
    if (c.kind === "say") return c.line.dur + BREATH;
    if (c.kind === "read") return readingLength(c) + BREATH;
    if (short) return c.short;
    return c.secs ?? 0;
  };
  const spoken = cues.reduce((sum, c) => sum + fixed(c), 0);
  const share = (c: Cue) => (c.kind === "silence" ? (c.share ?? 0) : 0);
  const shares = cues.reduce((sum, c) => sum + share(c), 0);
  const left = settings.minutes * 60 - spoken;
  if (!short && left <= 0) throw new Error("The spoken parts are longer than the prayer");
  const capped = (c: Cue) =>
    c.kind === "silence" && c.upTo !== undefined
      ? Math.min(c.upTo, (left * share(c)) / shares)
      : undefined;
  const capping = cues.filter((c) => capped(c) !== undefined);
  const spare = left - capping.reduce((sum, c) => sum + (capped(c) ?? 0), 0);
  const free = shares - capping.reduce((sum, c) => sum + share(c), 0);

  let t = 0;
  const placed: Placed[] = [];
  const sounds: Sound[] = [];
  for (const c of cues) {
    const extra = short ? 0 : (capped(c) ?? (spare * share(c)) / (free || 1));
    const dur = fixed(c) + extra;
    placed.push({ ...c, start: t, dur });
    if (c.kind === "bell") sounds.push({ start: t, bell: true });
    if (c.kind === "say")
      sounds.push({ start: t, clip: c.line.clip, at: c.line.at, dur: c.line.dur });
    if (c.kind === "read")
      for (const p of phrasesOf(c))
        sounds.push({ start: t + p.start, clip: c.passage.clip, at: p.at, dur: p.dur });
    if (c.kind === "silence" && c.bells && settings.every) {
      const gap = short ? dur / 2 : settings.every * 60;
      // Not in the last half minute, where it would crowd the closing bell.
      for (let b = gap; b < dur - (short ? 1 : 30); b += gap)
        sounds.push({ start: t + b, bell: true });
    }
    t += dur;
  }
  return { cues: placed, sounds, total: t };
}

/**
 * The cue playing at `time`. A browser rounds a seek down by a microsecond or so, which must
 * still count as the cue it was sent to, not the end of the one before.
 */
export const cueAt = (t: Timeline, time: number) =>
  t.cues.findLast((c) => c.start <= time + 0.01) ?? t.cues[0];

export const silenceIn = (t: Timeline) =>
  t.cues.reduce((sum, c) => sum + (c.kind === "silence" ? c.dur : 0), 0);
