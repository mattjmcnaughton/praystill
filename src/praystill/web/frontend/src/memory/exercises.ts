import { alone } from "../content";
import type { MemoryCard, ReviewResult } from "../lib/backend";

/**
 * The exercises of one review. Each passage gets two or three, chosen by how
 * well it is known: hearing and ordering it at first, then filling gaps, then
 * saying it from first letters, then saying it with no help at all.
 */
export type Exercise =
  | { kind: "hear"; card: number }
  | { kind: "order"; card: number; pieces: string[]; shuffled: number[] }
  /** `words` is the passage split at spaces; each blank is a word to choose. */
  | { kind: "gap"; card: number; words: string[]; blanks: Blank[]; retry?: boolean }
  | { kind: "phrase"; card: number; phrases: string[]; blank: number; options: string[] }
  /** Pair references with their opening words. `shuffled` orders the words. */
  | { kind: "match"; cards: number[]; openings: string[]; shuffled: number[] }
  | { kind: "letters"; card: number }
  | { kind: "recite"; card: number };

export type Blank = { at: number; options: string[] };

/** Small words a gap never hides: they teach nothing about the verse. */
const SMALL = new Set(
  "the and that this with from have your will they them their there what when shall unto into upon were been also than then these those which while about".split(
    " ",
  ),
);
/** Words to choose from when the passages of a review give too few. */
const SPARE = [
  "light",
  "mercy",
  "heart",
  "peace",
  "faith",
  "grace",
  "river",
  "bread",
  "night",
  "hope",
];

export const textOf = (card: Pick<MemoryCard, "phrases">) =>
  card.phrases.map((p) => p.text).join(" ");
/** A word without the punctuation around it. */
export const bare = (word: string) => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");

/** "“Be still and know" as "“B s a k": each word's first letter, with its punctuation. */
export const firstLetters = (word: string) =>
  word.replace(/^([^\p{L}\p{N}]*)([\p{L}\p{N}])[\p{L}\p{N}’'-]*/u, "$1$2");

/** A repeatable random number source, so a review is the same if it is drawn again. */
export function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], next: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** An order of 0…n-1 that is never the right one, when n > 1. */
function mixed(n: number, next: () => number): number[] {
  const order = Array.from({ length: n }, (_, i) => i);
  if (n < 2) return order;
  let out = shuffle(order, next);
  while (out.every((v, i) => v === i)) out = shuffle(order, next);
  return out;
}

/** Words a gap may hide: lower case, so the options give nothing away, and not small. */
const hideable = (word: string) => {
  const b = bare(word);
  return b.length >= 4 && b === b.toLowerCase() && !SMALL.has(b);
};

/** The passage in three to eight pieces to put in order. */
export function piecesOf(card: Pick<MemoryCard, "phrases">): string[] {
  const phrases = card.phrases.map((p) => p.text);
  if (phrases.length >= 3) {
    const size = Math.ceil(phrases.length / 8);
    const out: string[] = [];
    for (let i = 0; i < phrases.length; i += size) out.push(phrases.slice(i, i + size).join(" "));
    return out;
  }
  const words = textOf(card).split(" ");
  const parts = Math.min(3, words.length);
  return Array.from({ length: parts }, (_, i) =>
    words
      .slice(Math.round((i * words.length) / parts), Math.round(((i + 1) * words.length) / parts))
      .join(" "),
  ).filter(Boolean);
}

function gap(card: MemoryCard, index: number, count: number, pool: string[], next: () => number) {
  const words = textOf(card).split(" ");
  const candidates = words.map((_, i) => i).filter((i) => hideable(words[i]));
  const chosen = shuffle(candidates, next)
    .filter((i, k, all) => all.findIndex((j) => bare(words[j]) === bare(words[i])) === k)
    .slice(0, count)
    .sort((a, b) => a - b);
  const blanks = chosen.map((at) => {
    const right = bare(words[at]);
    const others = shuffle(
      [...new Set([...pool, ...SPARE])].filter((w) => w !== right),
      next,
    ).slice(0, 3);
    return { at, options: shuffle([right, ...others], next) };
  });
  return { kind: "gap" as const, card: index, words, blanks };
}

/** One more gap for a passage that slipped, asked again at the end of the review. */
export function again(cards: MemoryCard[], index: number, seed: number): Exercise {
  const next = random(seed * 31 + index);
  return { ...gap(cards[index], index, 1, poolOf(cards), next), retry: true };
}

const poolOf = (cards: MemoryCard[]) => [
  ...new Set(cards.flatMap((c) => textOf(c).split(" ").filter(hideable).map(bare))),
];

/** Every exercise of today's review, in order. */
export function plan(cards: MemoryCard[], seed = 1): Exercise[] {
  const next = random(seed);
  const pool = poolOf(cards);
  const phrases = cards.flatMap((c) => c.phrases.map((p) => p.text));
  const out: Exercise[] = [];

  const known = cards.map((_, i) => i).filter((i) => cards[i].reviews > 0);
  if (known.length >= 3) {
    const three = known.slice(0, 3);
    out.push({
      kind: "match",
      cards: three,
      openings: three.map((i) => alone(cards[i].phrases[0].text)),
      shuffled: mixed(3, next),
    });
  }

  cards.forEach((card, i) => {
    const order = () => {
      const pieces = piecesOf(card);
      out.push({ kind: "order", card: i, pieces, shuffled: mixed(pieces.length, next) });
    };
    const gaps = (n: number) => {
      const g = gap(card, i, n, pool, next);
      if (g.blanks.length) out.push(g);
      else order();
    };
    const phrase = () => {
      const own = card.phrases.map((p) => p.text);
      if (own.length < 2) return gaps(2);
      const blank = Math.floor(next() * own.length);
      const others = shuffle(
        phrases.filter((p) => p !== own[blank]),
        next,
      ).slice(0, 3);
      out.push({
        kind: "phrase",
        card: i,
        phrases: own,
        blank,
        options: shuffle([own[blank], ...others], next),
      });
    };
    const letters = () => out.push({ kind: "letters", card: i });
    const recite = () => out.push({ kind: "recite", card: i });

    if (card.reviews === 0) {
      out.push({ kind: "hear", card: i });
      order();
      gaps(1);
    } else if (card.step === 0) {
      order();
      gaps(1);
    } else if (card.step === 1) {
      gaps(2);
      letters();
    } else if (card.step === 2) {
      phrase();
      letters();
    } else if (card.step === 3) {
      letters();
      recite();
    } else recite();
  });
  return out;
}

/** The passages an exercise is about. */
export const cardsOf = (e: Exercise) => ("cards" in e ? e.cards : [e.card]);

/** How a review went, from the worst thing that happened in its exercises. */
export const worse = (a: ReviewResult, b: ReviewResult): ReviewResult =>
  a === "again" || b === "again" ? "again" : a === "nearly" || b === "nearly" ? "nearly" : "good";
