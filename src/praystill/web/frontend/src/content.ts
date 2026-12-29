import guideData from "./assets/guide.json";
import passageData from "./assets/passages.json";
import starters from "./assets/starters.json";

/** `at` and `dur` are where the phrase sits in the passage's one recording, in seconds. */
export type Phrase = { text: string; indent: boolean; at: number; dur: number };
/** `clip` is the recording: a bundled clip name, or the server's URL for it. */
export type Passage = { id: string; ref: string; clip: string; phrases: Phrase[] };
export type Line = { clip: string; at: number; dur: number; text: string };

/** Who reads the passages and guides the prayer. */
export type Voice = keyof typeof guideData;
export type GuideLines = Record<keyof typeof guideData.male, Line>;

/** Sample passages, recorded once for Storybook and tests. */
export const passages: Passage[] = passageData.map((p) => ({ ...p, clip: `samples/${p.id}` }));
/** Well-known passages everyone is offered. Each is recorded once in each voice, like any other. */
export { starters };
export const guides: Record<Voice, GuideLines> = guideData;
/** What the guide says. The words are the same in either voice. */
export const guide = guides.male;

export const quotes = {
  morning: {
    text: "In the morning, O LORD, You hear my voice; at daybreak I lay my plea before You and wait in expectation.",
    ref: "Psalm 5:3",
  },
  evening: {
    text: "I will lie down and sleep in peace, for You alone, O LORD, make me dwell in safety.",
    ref: "Psalm 4:8",
  },
};

export const movements = ["Read", "Meditate", "Pray", "Contemplate"] as const;

export const examenSteps = [
  { id: "still", title: "Be still" },
  { id: "thanks", title: "Give thanks" },
  { id: "walk", title: "Walk back through the day" },
  { id: "talk", title: "Talk to God" },
  { id: "ahead", title: "Look toward tomorrow" },
] as const;

export type ExamenStep = (typeof examenSteps)[number]["id"];

export const clock = (hour: number) => {
  const m = Math.round(hour * 4) * 15;
  const h = Math.floor(m / 60);
  return `${h % 12 || 12}:${String(m % 60).padStart(2, "0")}\u00a0${h < 12 ? "am" : "pm"}`;
};

/** A phrase as it stands alone, without the comma or semicolon that joined it to the next. */
export const alone = (text: string) => text.replace(/[,;—]$/, "");
