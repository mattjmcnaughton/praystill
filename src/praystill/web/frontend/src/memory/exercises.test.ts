import { describe, expect, it } from "vitest";
import type { MemoryCard } from "../lib/backend";
import { bare, firstLetters, piecesOf, plan, worse } from "./exercises";

const card = (id: number, step: number, reviews: number, phrases: string[]): MemoryCard => ({
  id,
  reference: `Ode 1:${id}`,
  book: "ODE",
  chapter: 1,
  first: id,
  last: id,
  step,
  reviews,
  due_on: "2030-01-15", // fixed-date: ok
  phrases: phrases.map((text) => ({ text, indent: false })),
  recording: null,
});

const river = card(1, 0, 0, [
  "The river is wide and slow,",
  "the lamps are lit along it.",
  "Rest here a while; the bread is warm.",
]);

describe("planning a review", () => {
  it("meets a new passage by hearing it, ordering it, then one gap", () => {
    expect(plan([river]).map((e) => e.kind)).toEqual(["hear", "order", "gap"]);
  });

  it("asks more of a passage the more panes it has lit", () => {
    const kinds = (step: number) => plan([{ ...river, step, reviews: 3 }]).map((e) => e.kind);
    expect(kinds(0)).toEqual(["order", "gap"]);
    expect(kinds(1)).toEqual(["gap", "letters"]);
    expect(kinds(2)).toEqual(["phrase", "letters"]);
    expect(kinds(3)).toEqual(["letters", "recite"]);
    expect(kinds(6)).toEqual(["recite"]);
  });

  it("starts with matching only when three passages already learned are due", () => {
    const known = [2, 3, 4].map((i) => card(i, 2, 4, [`Opening of ${i},`, "and the rest."]));
    expect(plan([river, ...known.slice(0, 2)])[0].kind).toBe("hear");
    const first = plan([river, ...known])[0];
    expect(first.kind).toBe("match");
    if (first.kind !== "match") return;
    expect(first.cards).toEqual([1, 2, 3]);
    expect(first.openings).toEqual(["Opening of 2", "Opening of 3", "Opening of 4"]);
    expect(first.shuffled).not.toEqual([0, 1, 2]);
  });

  it("hides a word worth learning and offers it among four different words", () => {
    for (let seed = 1; seed < 40; seed++) {
      const g = plan([{ ...river, step: 1, reviews: 2 }], seed)[0];
      if (g.kind !== "gap") throw new Error(g.kind);
      expect(g.blanks).toHaveLength(2);
      for (const { at, options } of g.blanks) {
        const right = bare(g.words[at]);
        // Never a capital, which would give it away, nor a word like "the".
        expect(right).toBe(right.toLowerCase());
        expect(["the", "and", "is", "it"]).not.toContain(right);
        expect(options).toContain(right);
        expect(new Set(options).size).toBe(4);
      }
    }
  });

  it("never offers the pieces already in order", () => {
    for (let seed = 1; seed < 40; seed++) {
      const o = plan([river], seed)[1];
      if (o.kind !== "order") throw new Error(o.kind);
      expect(o.shuffled).not.toEqual([0, 1, 2]);
    }
  });
});

describe("pieces to order", () => {
  it("cuts a one-phrase verse into three", () => {
    expect(piecesOf(card(1, 0, 0, ["Jesus wept and the crowd watched him."]))).toEqual([
      "Jesus wept",
      "and the crowd",
      "watched him.",
    ]);
  });

  it("joins neighbouring phrases so there are never more than eight", () => {
    const many = card(
      1,
      0,
      0,
      Array.from({ length: 11 }, (_, i) => `p${i}`),
    );
    const pieces = piecesOf(many);
    expect(pieces.length).toBeLessThanOrEqual(8);
    expect(pieces.join(" ")).toBe(many.phrases.map((p) => p.text).join(" "));
  });
});

it("keeps each word's first letter and its punctuation", () => {
  expect("“Be still and know that I am God;".split(" ").map(firstLetters).join(" ")).toBe(
    "“B s a k t I a G;",
  );
  expect(firstLetters("earth.”")).toBe("e.”");
  expect(firstLetters("Father’s")).toBe("F");
});

it("grades a review by the worst thing that happened", () => {
  expect(worse("good", "nearly")).toBe("nearly");
  expect(worse("nearly", "again")).toBe("again");
  expect(worse("good", "good")).toBe("good");
});
