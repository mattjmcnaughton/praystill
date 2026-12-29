import { starters } from "./content";
import type { Part, PassageSummary, Routine, RoutineIn, Step, Verses } from "./lib/backend";

export const practiceNames: Record<Step["practice"], string> = {
  lectio: "Lectio divina",
  word: "Contemplative prayer",
  examen: "Examen",
  memorize: "Memorize",
  read: "Read",
};

/** A practice as a new step: what its setup screen starts with. */
export const newStep = (practice: Step["practice"]): Step =>
  ({
    lectio: { practice: "lectio", minutes: 10, passage: "next" },
    word: { practice: "word", minutes: 10, word: "peace" },
    examen: { practice: "examen", pace: "guided", stretches: false, minutes: 10 },
    memorize: { practice: "memorize", new: true },
    read: { practice: "read" },
  })[practice] as Step;

/** The three everyone starts with; the server holds the same. */
export const startingRoutines: RoutineIn[] = [
  {
    name: "Morning",
    part: "morning",
    off: false,
    skipped_on: null,
    done_on: null,
    steps: [newStep("lectio"), newStep("memorize")],
  },
  {
    name: "Midday",
    part: "midday",
    off: false,
    skipped_on: null,
    done_on: null,
    steps: [newStep("read"), { practice: "word", minutes: 5, word: "Jesus" }],
  },
  {
    name: "Night",
    part: "night",
    off: false,
    skipped_on: null,
    done_on: null,
    steps: [{ ...newStep("examen"), stretches: true } as Step, newStep("word")],
  },
];

/** Minutes a step takes, and whether that is exact or a guess. */
export function length(step: Step): [number, boolean] {
  if (step.practice === "lectio" || step.practice === "word") return [step.minutes, true];
  if (step.practice === "examen")
    return step.pace === "guided" ? [step.minutes, true] : [10, false];
  if (step.practice === "memorize") return [step.new ? 5 : 2, false];
  return [5, false];
}
export const lengthLabel = (step: Step) => {
  const [m, exact] = length(step);
  return exact ? `${m} min` : `about ${m} min`;
};
export const total = (r: RoutineIn) => r.steps.reduce((n, s) => n + length(s)[0], 0);

/** "Lectio divina, then Memorize". */
export function listed(r: RoutineIn): string {
  const names = r.steps.map((s) => practiceNames[s.practice]);
  return names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")}, then ${names[names.length - 1]}`;
}

/** What a step will do, in a few words. */
export function detail(step: Step): string {
  if (step.practice === "lectio")
    return step.passage === "next" ? "the next of the Psalms" : "choose each time";
  if (step.practice === "word") return `“${step.word}”`;
  if (step.practice === "examen")
    return `${step.pace === "guided" ? "hands-free" : "at your own pace"}${step.stretches ? ", gentle stretches" : ""}`;
  if (step.practice === "memorize") return step.new ? "reviews, and a new passage" : "reviews only";
  return "a chapter, from where you stopped";
}

export const parts: [Part, string][] = [
  ["morning", "morning"],
  ["midday", "midday"],
  ["night", "night"],
  ["any", "any"],
];

/** The part of the day an hour falls in: morning until 11, midday until 5. */
export function partAt(date: Date): Exclude<Part, "any"> {
  const h = date.getHours();
  return h >= 4 && h < 11 ? "morning" : h >= 11 && h < 17 ? "midday" : "night";
}

/** The routine home offers now: the first one on for this part of the day, else for any. */
export function offered(routines: Routine[], at: Date): Routine | undefined {
  const on = routines.filter((r) => !r.off && r.steps.length);
  const part = partAt(at);
  return on.find((r) => r.part === part) ?? on.find((r) => r.part === "any");
}

const psalms = starters.find((g) => g.name === "Psalms")?.passages ?? [];

/**
 * The Psalm after the one last prayed, preferring one already recorded in this voice,
 * so a routine rarely stops to ask about recording.
 */
export function nextPsalm(last: string | undefined, known: PassageSummary[] = []): Verses {
  const from = psalms.findIndex((p) => p.ref === last);
  const order = psalms.map((_, i) => psalms[(from + 1 + i) % psalms.length]);
  const ready = new Set(known.filter((p) => p.ready).map((p) => p.reference));
  const { book, chapter, first, last: end } = order.find((p) => ready.has(p.ref)) ?? order[0];
  return { book, chapter, first, last: end };
}
