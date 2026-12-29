import { type Voice, passages, starters } from "../content";
import type { Backend, Me, Prayer, ServerPassage } from "./backend";

/**
 * An in-memory server for Storybook and tests, holding the sample passages.
 * The first sample is recorded already; the others are recorded when asked.
 */
export function fakeBackend({
  recordMs = 2500,
  keyHint = "4c2e" as string | null,
}: { recordMs?: number; keyHint?: string | null } = {}): Backend & { saved: Prayer[] } {
  const me: Me = {
    email: "friend@example.test",
    voice: "male",
    model_key_hint: keyHint,
    keys_enabled: true,
    kept: null,
    last_passage: null,
  };
  const recorded = new Set([`${passages[0].id}:male`, `${passages[0].id}:female`]);
  const saved: Prayer[] = [];
  const later = <T>(value: T, ms = 150) =>
    new Promise<T>((resolve) => setTimeout(() => resolve(structuredClone(value)), ms));
  const asServer = (i: number, voice: Voice): ServerPassage => {
    const p = passages[i];
    const ready = recorded.has(`${p.id}:${voice}`);
    return {
      id: i + 1,
      reference: p.ref,
      phrases: p.phrases.map(({ text, indent }) => ({ text, indent })),
      recording: ready
        ? {
            id: i + 1,
            voice,
            status: "ready",
            // The sample clips are all in one voice.
            audio_url: p.clip,
            duration: null,
            phrase_times: p.phrases.map(({ at, dur }) => ({ at, dur })),
          }
        : null,
    };
  };
  return {
    saved,
    me: () => later(me),
    setVoice: async (voice) => {
      me.voice = voice;
      return later({ voice });
    },
    saveKey: async (key) => {
      if (!key.startsWith("sk-or-")) throw new Error("An OpenRouter key starts with sk-or-.");
      me.model_key_hint = key.slice(-4);
      return later({}, 600);
    },
    removeKey: async () => {
      me.model_key_hint = null;
      return later({});
    },
    signOut: () => later({}),
    books: () =>
      later([
        { code: "PSA", name: "Psalm", common_name: "Psalms", chapters: 150 },
        { code: "MAT", name: "Matthew", common_name: "Matthew", chapters: 28 },
      ]),
    chapter: (_book, chapter) =>
      later(
        Array.from({ length: 6 }, (_, i) => ({
          verse: i + 1,
          text: `Verse ${i + 1} of chapter ${chapter}, as the Berean Standard Bible has it.`,
        })),
      ),
    passages: () =>
      later(
        passages
          .map((p, i) => ({
            id: i + 1,
            reference: p.ref,
            ready: recorded.has(`${p.id}:${me.voice}`),
          }))
          .filter((p, i) => i < 2 || p.ready),
      ),
    passage: (id) => later(asServer(id - 1, me.voice)),
    // The sample with these verses, or the last one for any others.
    choose: ({ book, chapter, first }) => {
      const ref = starters
        .flatMap((g) => g.passages)
        .find((s) => s.book === book && s.chapter === chapter && s.first === first)?.ref;
      const i = passages.findIndex((p) => p.ref === ref);
      return later(asServer(i < 0 ? passages.length - 1 : i, me.voice));
    },
    record: async (id) => {
      if (!me.model_key_hint) throw new Error("Add your OpenRouter key in Settings.");
      await later(null, recordMs);
      recorded.add(`${passages[id - 1].id}:${me.voice}`);
      return asServer(id - 1, me.voice);
    },
    savePrayer: async (prayer) => {
      const row: Prayer = {
        id: saved.length + 1,
        practice: prayer.practice,
        reference: prayer.passage_id ? passages[prayer.passage_id - 1].ref : null,
        word: prayer.word ?? null,
        kept_phrase: prayer.kept_phrase ?? null,
        minutes: prayer.minutes,
        started_at: prayer.started_at,
        ended_at: prayer.ended_at,
        completed: prayer.completed,
      };
      saved.unshift(row);
      if (row.kept_phrase)
        me.kept = { phrase: row.kept_phrase, reference: row.reference, at: row.ended_at };
      if (prayer.passage_id)
        me.last_passage = { id: prayer.passage_id, reference: row.reference ?? "", ready: true };
      return later(row);
    },
    prayers: () => later(saved),
  };
}
