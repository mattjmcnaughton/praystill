import { describe, expect, it } from "vitest";
import { passages } from "../content";
import {
  type Settings,
  cueAt,
  examen,
  examenAtOwnPace,
  layOut,
  lectio,
  oneWord,
  silenceIn,
} from "./timeline";

const at = (minutes: number, every = 0): Settings => ({ minutes, bell: "Bowl", every });

describe("layOut", () => {
  it.each(passages.map((p) => [p.ref, p] as const))(
    "fits lectio with %s to the chosen length by stretching only the silence",
    (_, passage) => {
      const ten = layOut(lectio(passage), at(10));
      const twenty = layOut(lectio(passage), at(20));
      expect(ten.total).toBeCloseTo(600);
      expect(twenty.total).toBeCloseTo(1200);
      expect(silenceIn(twenty) - silenceIn(ten)).toBeCloseTo(600);
      expect(ten.cues.every((c) => c.dur > 0)).toBe(true);
    },
  );

  it("fits the examen and one-word prayer too", () => {
    expect(layOut(examen(), at(5)).total).toBeCloseTo(300);
    expect(layOut(oneWord(), at(20)).total).toBeCloseTo(1200);
  });

  it("closes the one-word prayer with two minutes of silence, or half of it in one minute", () => {
    const closing = (t: ReturnType<typeof layOut>) =>
      t.cues.filter((c) => c.kind === "silence").map((c) => c.dur);
    for (const voice of ["female", "male"] as const) {
      for (const minutes of [5, 30]) {
        const t = layOut(oneWord(voice), at(minutes));
        expect(t.total).toBeCloseTo(minutes * 60);
        expect(closing(t)[1]).toBeCloseTo(120);
      }
      const one = layOut(oneWord(voice), at(1));
      const [rest, close] = closing(one);
      expect(one.total).toBeCloseTo(60);
      expect(rest).toBeGreaterThan(10);
      expect(close).toBeCloseTo(rest);
    }
  });

  it("gives the examen at your own pace one spoken line and one wait per step", () => {
    const { cues, total } = layOut(examenAtOwnPace(), at(5));
    const order = (kind: string) => cues.filter((c) => c.kind === kind).map((c) => c.step);
    expect(order("silence")).toEqual(["still", "thanks", "walk", "talk", "ahead"]);
    expect(order("say")).toEqual(["still", "thanks", "walk", "talk", "ahead", "night"]);
    expect(total).toBeGreaterThan(20);
    expect(total).toBeLessThan(90);
  });

  it("opens each examen step with its stretch, inside the chosen length", () => {
    const steps = ["still", "thanks", "walk", "talk", "ahead"];
    for (const voice of ["female", "male"] as const) {
      const guided = layOut(examen(voice, true), at(5));
      const own = layOut(examenAtOwnPace(voice, true), at(5));
      expect(guided.total).toBeCloseTo(300);
      expect(guided.cues.every((c) => c.dur > 0)).toBe(true);
      for (const { cues } of [guided, own]) {
        for (const step of steps) {
          const spoken = cues.filter((c) => c.step === step && c.kind === "say");
          expect(spoken.map((c) => !!c.move)).toEqual([true, false]);
        }
      }
    }
  });

  it("counts a seek the browser rounded down as the step it was sent to", () => {
    const timeline = layOut(examenAtOwnPace(), at(5));
    for (const step of ["thanks", "walk", "talk", "ahead"]) {
      const cue = timeline.cues.find((c) => c.step === step);
      expect(cueAt(timeline, (cue?.start ?? 0) - 1e-6).step).toBe(step);
    }
  });

  it("reads the same recording more slowly each time", () => {
    const reads = layOut(lectio(passages[0]), at(10)).cues.filter((c) => c.kind === "read");
    expect(reads).toHaveLength(4);
    expect(reads[1].dur).toBeGreaterThan(reads[0].dur);
    expect(reads[3].dur).toBeGreaterThan(reads[2].dur);
  });

  it("rings interval bells inside the silence, clear of the closing bell", () => {
    const { cues, sounds } = layOut(oneWord(), at(20, 5));
    const rest = cues.find((c) => c.step === "Rest");
    if (!rest) throw new Error("no rest");
    const inside = sounds
      .filter((s) => "bell" in s && s.start > rest.start && s.start < rest.start + rest.dur)
      .map((s) => s.start - rest.start);
    expect(inside).toEqual([300, 600, 900].map((n) => expect.closeTo(n)));
  });

  it("refuses a length the spoken parts do not fit", () => {
    expect(() => layOut(lectio(passages[2]), at(1))).toThrow();
  });
});
