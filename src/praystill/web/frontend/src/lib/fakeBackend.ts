import john15 from "../assets/john-15.json";
import { type Voice, passages, starters } from "../content";
import { startingRoutines } from "../routines";
import type {
  AgentSettings,
  ApiKey,
  Backend,
  Conversation,
  Me,
  MemoryCard,
  Prayer,
  Routine,
  ServerPassage,
  Streak,
  ToolCall,
  Turn,
} from "./backend";
import { today } from "./backend";

/** The six-step schedule, as the server keeps it: days until the next review, by panes lit. */
const INTERVALS = [1, 3, 7, 16, 35, 90, 180];
const plusDays = (n: number) => today(new Date(Date.now() + n * 86_400_000));

/**
 * An in-memory server for Storybook and tests, holding the sample passages.
 * The first sample is recorded already; the others are recorded when asked.
 * `conversations` are the companion's earlier ones.
 */
export function fakeBackend({
  recordMs = 2500,
  replyMs = 700,
  keyHint = "4c2e" as string | null,
  conversations = [] as Conversation[],
  prayers = [] as Prayer[],
  streak = { today: "2026-12-29", days: [] as string[], in_a_row: 0, longest: 0 } as Streak,
  memorizing = false,
  reminders = [] as string[],
}: {
  recordMs?: number;
  replyMs?: number;
  keyHint?: string | null;
  conversations?: Conversation[];
  /** Prayers already saved, newest first, with the streak they make. */
  prayers?: Prayer[];
  streak?: Streak;
  /** Start with four sample passages being memorized, three of them due today. */
  memorizing?: boolean;
  /** Daily reminder times, "HH:MM:SS". */
  reminders?: string[];
} = {}): Backend & { saved: Prayer[] } {
  const me: Me = {
    email: "friend@example.test",
    voice: "male",
    model_key_hint: keyHint,
    keys_enabled: true,
    kept: null,
    last_passage: null,
    reading: null,
    memory_due: 0,
    reminder_times: reminders,
    push_key: "BFakeServerKeyForStorybookOnly",
  };
  let routines: Routine[] = startingRoutines.map((r, i) => ({ ...structuredClone(r), id: i + 1 }));
  let nextRoutine = routines.length + 1;
  const lit = new Map<string, Set<number>>();
  const verseText = (book: string, chapter: number) =>
    book === "JHN" && chapter === 15
      ? (john15 as [number, string][]).map(([verse, text]) => ({ verse, text }))
      : Array.from({ length: 6 }, (_, i) => ({
          verse: i + 1,
          text: `Verse ${i + 1} of chapter ${chapter}, as the Berean Standard Bible has it.`,
        }));
  const sample = (i: number, step: number, due: number): MemoryCard => {
    const p = passages[i];
    return {
      id: i + 1,
      reference: p.ref,
      book: "PSA",
      chapter: 1,
      first: 1,
      last: 1,
      step,
      reviews: step + 2,
      due_on: plusDays(due),
      phrases: p.phrases.map(({ text, indent }) => ({ text, indent })),
      recording: null,
    };
  };
  const cards: MemoryCard[] = memorizing
    ? [sample(2, 2, 0), sample(1, 1, 0), sample(0, 3, 0), sample(3, 4, 9)]
    : [];
  const isDue = (c: MemoryCard) => c.due_on !== null && c.due_on <= today();
  const dueToday = () => {
    const fresh = cards.filter((c) => c.reviews === 0 && isDue(c)).slice(0, 1);
    return [...fresh, ...cards.filter((c) => c.reviews > 0 && isDue(c))];
  };
  const recorded = new Set([`${passages[0].id}:male`, `${passages[0].id}:female`]);
  const saved: Prayer[] = structuredClone(prayers);
  const agent: AgentSettings = {
    agent_mode: "apply_directly",
    external_agent_mode: "apply_directly",
    agent_reads_prayers: false,
    external_reads_prayers: false,
    model: "anthropic/claude-sonnet-5.5",
  };
  const keys: ApiKey[] = [];
  const talks = new Map<string, Conversation>(conversations.map((c) => [c.id, structuredClone(c)]));
  const archived = new Set<string>();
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
    me: () => later({ ...me, memory_due: dueToday().length, routines }),
    keepPlace: async (at) => {
      const name = at.book === "JHN" ? "John" : at.book === "PSA" ? "Psalm" : "Matthew";
      me.reading = { ...at, reference: `${name} ${at.chapter}:${at.verse}` };
      return later(me.reading);
    },
    chapterHighlights: (book, chapter) =>
      later([...(lit.get(`${book} ${chapter}`) ?? [])].sort((a, b) => a - b)),
    highlight: async (book, chapter, verses, on) => {
      const set = lit.get(`${book} ${chapter}`) ?? new Set<number>();
      for (const v of verses) on ? set.add(v) : set.delete(v);
      lit.set(`${book} ${chapter}`, set);
      return later([...set].sort((a, b) => a - b));
    },
    highlights: () =>
      later(
        [...lit.entries()].flatMap(([key, set]) => {
          const [book, chapter] = key.split(" ");
          return [...set].map((verse) => ({
            reference: `${book === "JHN" ? "John" : book} ${chapter}:${verse}`,
            book,
            chapter: Number(chapter),
            verse,
            text: verseText(book, Number(chapter))[verse - 1]?.text ?? "",
          }));
        }),
      ),
    memory: () => later({ due: dueToday(), items: cards }),
    memorize: async ({ book, chapter, first, last }) => {
      const text = verseText(book, chapter)
        .filter((v) => v.verse >= first && v.verse <= last)
        .map((v) => v.text)
        .join(" ");
      const name = book === "JHN" ? "John" : book;
      const card: MemoryCard = {
        id: cards.length + 1,
        reference: `${name} ${chapter}:${first === last ? first : `${first}–${last}`}`,
        book,
        chapter,
        first,
        last,
        step: 0,
        reviews: 0,
        due_on: today(),
        phrases: text.split(/(?<=[,;.?!])\s+/).map((t) => ({ text: t, indent: false })),
        recording: null,
      };
      cards.unshift(card);
      return later({ cards: [card] });
    },
    review: async (id, result) => {
      const c = cards.find((x) => x.id === id);
      if (!c) throw new Error("No such passage being memorized.");
      if (c.reviews === 0) c.due_on = plusDays(1);
      else if (result === "again") {
        c.step = Math.max(0, c.step - 2);
        c.due_on = plusDays(1);
      } else {
        if (result === "good") c.step = Math.min(6, c.step + 1);
        c.due_on = plusDays(INTERVALS[c.step]);
      }
      c.reviews += 1;
      const { phrases, recording, ...item } = c;
      return later(item);
    },
    forget: async (id) => {
      cards.splice(
        cards.findIndex((c) => c.id === id),
        1,
      );
      return later({ forgotten: id });
    },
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
    setReminders: async (times) => {
      me.reminder_times = [...new Set(times.map((t) => `${t.slice(0, 5)}:00`))].sort();
      return later({ reminder_times: me.reminder_times });
    },
    createRoutine: async (routine) => {
      const made = { ...structuredClone(routine), name: routine.name.trim(), id: nextRoutine++ };
      routines = [...routines, made];
      return later(made);
    },
    updateRoutine: async (id, routine) => {
      const found = routines.find((r) => r.id === id);
      if (!found) throw new Error("No such routine.");
      Object.assign(found, structuredClone(routine), { name: routine.name.trim() });
      return later(found);
    },
    deleteRoutine: async (id) => {
      routines = routines.filter((r) => r.id !== id);
      return later({});
    },
    signOut: () => later({}),
    books: () =>
      later([
        { code: "PSA", name: "Psalm", common_name: "Psalms", chapters: 150 },
        { code: "MAT", name: "Matthew", common_name: "Matthew", chapters: 28 },
        { code: "JHN", name: "John", common_name: "John", chapters: 21 },
      ]),
    chapter: (book, chapter) => later(verseText(book, chapter)),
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
    streak: () => later(streak),
    agentSettings: () => later(agent),
    setAgentSettings: async (change) => {
      Object.assign(agent, change);
      return later(agent);
    },
    apiKeys: () => later(keys),
    createApiKey: async (name) => {
      const key = `psk_${crypto.randomUUID().replaceAll("-", "")}`;
      const row = {
        id: keys.length + 1,
        name,
        hint: key.slice(-4),
        client_host: null,
        created_at: new Date().toISOString(),
        last_used_at: null,
      };
      keys.push(row);
      return later({ ...row, key });
    },
    oauthRequest: () =>
      later({
        client_name: "Claude",
        client_host: "claude.example.test",
        redirect_host: "claude.example.test",
        loopback: false,
        email: "friend@example.test",
        mode: agent.external_agent_mode,
        reads_prayers: agent.external_reads_prayers,
      }),
    answerOAuth: () => later({ redirect_to: "#answered" }),
    revokeApiKey: async (id) => {
      keys.splice(
        keys.findIndex((k) => k.id === id),
        1,
      );
      return later({ revoked: true });
    },
    conversations: () =>
      later(
        [...talks.values()]
          .filter((c) => !archived.has(c.id))
          .sort((a, b) => b.last_turn_at.localeCompare(a.last_turn_at))
          .map(({ id, title, last_turn_at }) => ({ id, title, last_turn_at })),
      ),
    changeConversation: async (id, { title, archived: archive }) => {
      const talk = talks.get(id);
      if (!talk) throw new Error("No such conversation.");
      if (title !== undefined) talk.title = title.trim();
      if (archive !== undefined) archived[archive ? "add" : "delete"](id);
      return later({ id, title: talk.title, last_turn_at: talk.last_turn_at });
    },
    conversation: async (id) => {
      const talk = talks.get(id);
      if (!talk) throw new Error("No such conversation.");
      return later(talk);
    },
    // A reply that searches, reads, and answers a word at a time.
    sendTurn: async (id, turn, on) => {
      if (!me.model_key_hint) throw new Error("Add your OpenRouter key in Settings first.");
      const at = new Date().toISOString();
      const talk = talks.get(id) ?? {
        id,
        title: turn.text.slice(0, 60),
        last_turn_at: at,
        turns: [],
      };
      talks.set(id, talk);
      archived.delete(id);
      talk.last_turn_at = at;
      talk.turns.push({
        ...turn,
        author: "person",
        status: "done",
        tool_calls: [],
        started_at: at,
      });
      const asksPrayers = /prayed|prayers|kept/i.test(turn.text);
      const calls: ToolCall[] = asksPrayers
        ? [{ tool: "list_prayers", status: agent.agent_reads_prayers ? "done" : "failed" }]
        : [
            { tool: "search_scripture", status: "done" },
            { tool: "read_passage", status: "done" },
            ...(/choose/i.test(turn.text)
              ? [
                  {
                    tool: "choose_passage",
                    status: "done" as const,
                    passage: { id: 3, reference: passages[2].ref },
                  },
                ]
              : []),
          ];
      for (const call of calls) {
        on.onToolStart?.(call.tool);
        await later(null, replyMs);
        on.onTool?.({ type: "tool", ...call });
      }
      const text =
        asksPrayers && !agent.agent_reads_prayers
          ? "Your prayers are private from me, so I can't see what you have prayed. You can let me read them in Settings, under Agents."
          : "Psalm 131 is short and quiet: “I have calmed and quieted my soul, like a weaned child with its mother.”\n\nIt suits a tired evening. Would you like me to choose it for your lectio?";
      let streamed = "";
      for (const word of text.split(/(?<= )/)) {
        await later(null, replyMs / 10);
        streamed += word;
        on.onText?.(word);
      }
      const reply: Turn = {
        id: crypto.randomUUID(),
        author: "agent",
        text: streamed,
        status: "done",
        tool_calls: calls,
        started_at: new Date().toISOString(),
      };
      talk.turns.push(reply);
      return { type: "done", turn_id: reply.id, text: streamed };
    },
  };
}
