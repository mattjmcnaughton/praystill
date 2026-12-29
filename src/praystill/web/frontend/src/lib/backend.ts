import { type Passage, type Voice, starters } from "../content";
import type { BellName } from "../session/timeline";
import { sendTurn } from "./agentStream";
import { ApiError, apiFetch, apiWrite } from "./api";

export type Book = { code: string; name: string; common_name: string; chapters: number };
/** `lines` is a verse of poetry set as its lines; null for prose. */
export type Verse = {
  verse: number;
  text: string;
  lines?: { text: string; indent: boolean }[] | null;
};
export type PassageSummary = { id: number; reference: string; ready: boolean };
export type Recording = {
  id: number;
  voice: Voice;
  status: "recording" | "ready";
  audio_url: string | null;
  duration: number | null;
  phrase_times: { at: number; dur: number }[] | null;
};
export type ServerPassage = {
  id: number;
  reference: string;
  phrases: { text: string; indent: boolean }[];
  recording: Recording | null;
};
export type Me = {
  email: string;
  voice: Voice;
  model_key_hint: string | null;
  keys_enabled: boolean;
  kept: { phrase: string; reference: string | null; at: string } | null;
  last_passage: PassageSummary | null;
  /** Where the person stopped reading, such as John 15:4. */
  reading: Reading | null;
  /** Passages due in today's review. */
  memory_due: number;
  /** Daily reminder times, "HH:MM:SS" on the phone's wall clock. */
  reminder_times: string[];
  /** The key a browser subscribes to reminders with; null when the server sends none. */
  push_key: string | null;
  /** Every routine, oldest first. */
  routines?: Routine[];
};
/** When home offers a routine. */
export type Part = "morning" | "midday" | "night" | "any";
/** One practice in a routine, with the settings its setup screen would ask for. */
export type Step =
  | { practice: "lectio"; minutes: number; passage: "next" | "choose" }
  | { practice: "word"; minutes: number; word: string }
  | { practice: "examen"; pace: "guided" | "own"; stretches: boolean; minutes: number }
  | { practice: "memorize"; new: boolean }
  | { practice: "read" };
export type RoutineIn = {
  name: string;
  part: Part;
  off: boolean;
  /** The person's own date it is skipped for, and the date last prayed to the end. */
  skipped_on: string | null;
  done_on: string | null;
  steps: Step[];
};
export type Routine = RoutineIn & { id: number };
export type Reading = { book: string; chapter: number; verse: number; reference: string };
export type Highlight = {
  reference: string;
  book: string;
  chapter: number;
  verse: number;
  text: string;
};
export type ReviewResult = "good" | "nearly" | "again";
/** A passage being memorized. `step` is how many of the six panes are lit. */
export type MemoryItem = {
  id: number;
  reference: string;
  book: string;
  chapter: number;
  first: number;
  last: number;
  step: number;
  reviews: number;
  /** The next review's day (YYYY-MM-DD), or null while it waits for the part before it. */
  due_on: string | null;
};
/** A passage in today's review, with what its exercises need. */
export type MemoryCard = MemoryItem & {
  phrases: { text: string; indent: boolean }[];
  recording: Recording | null;
};
export type Memory = { due: MemoryCard[]; items: MemoryItem[] };
export type Verses = { book: string; chapter: number; first: number; last: number };
export type Practice = "lectio" | "word" | "examen";
export type PrayerIn = {
  practice: Practice;
  passage_id?: number;
  word?: string;
  kept_phrase?: string;
  minutes: number;
  bell: BellName;
  every: number;
  started_at: string;
  ended_at: string;
  completed: boolean;
};
export type Prayer = {
  id: number;
  practice: Practice;
  reference: string | null;
  word: string | null;
  kept_phrase: string | null;
  minutes: number;
  started_at: string;
  ended_at: string;
  completed: boolean;
};

/** In the person's time zone: of the 7 days ending `today`, the `days` they prayed
 * (YYYY-MM-DD), the days `in_a_row` they have prayed, and their `longest` run. */
export type Streak = { today: string; days: string[]; in_a_row: number; longest: number };

export type AgentMode = "read_only" | "apply_directly";
/** What agents may do: `agent_*` is the companion, `external_*` every outside agent. */
export type AgentSettings = {
  agent_mode: AgentMode;
  external_agent_mode: AgentMode;
  agent_reads_prayers: boolean;
  external_reads_prayers: boolean;
  model: string;
};
export type ApiKey = {
  id: number;
  name: string;
  hint: string;
  /** Who published the app, when it connected through OAuth; null for a key. */
  client_host: string | null;
  created_at: string;
  last_used_at: string | null;
};
/** An app asking to connect. Its name and hosts are its own claims. */
export type OAuthRequest = {
  client_name: string;
  client_host: string;
  redirect_host: string;
  /** It runs on a computer, where any program could claim its name. */
  loopback: boolean;
  email: string;
  mode: AgentMode;
  reads_prayers: boolean;
};
export type ConversationSummary = { id: string; title: string; last_turn_at: string };
export type ToolCall = {
  tool: string;
  status: "done" | "failed";
  /** The passage it chose or recorded. */
  passage?: { id: number; reference: string } | null;
};
export type Turn = {
  id: string;
  author: "person" | "agent";
  text: string;
  status: "running" | "done" | "failed";
  tool_calls: ToolCall[];
  started_at: string;
};
export type Conversation = ConversationSummary & { turns: Turn[] };

/** Everything the app asks of the server. Storybook and tests pass a fake. */
export type Backend = {
  me(): Promise<Me>;
  keepPlace(at: { book: string; chapter: number; verse: number }): Promise<Reading>;
  chapterHighlights(book: string, chapter: number): Promise<number[]>;
  highlight(book: string, chapter: number, verses: number[], on: boolean): Promise<number[]>;
  highlights(): Promise<Highlight[]>;
  memory(): Promise<Memory>;
  memorize(verses: Verses): Promise<{ cards: MemoryCard[] }>;
  review(id: number, result: ReviewResult): Promise<MemoryItem>;
  forget(id: number): Promise<unknown>;
  setVoice(voice: Voice): Promise<unknown>;
  saveKey(key: string): Promise<unknown>;
  removeKey(): Promise<unknown>;
  setReminders(times: string[], timeZone: string): Promise<{ reminder_times: string[] }>;
  createRoutine(routine: RoutineIn): Promise<Routine>;
  updateRoutine(id: number, routine: RoutineIn): Promise<Routine>;
  deleteRoutine(id: number): Promise<unknown>;
  signOut(): Promise<unknown>;
  books(): Promise<Book[]>;
  chapter(book: string, chapter: number): Promise<Verse[]>;
  passages(): Promise<PassageSummary[]>;
  passage(id: number): Promise<ServerPassage>;
  choose(verses: Verses): Promise<ServerPassage>;
  record(id: number): Promise<ServerPassage>;
  savePrayer(prayer: PrayerIn): Promise<Prayer>;
  prayers(): Promise<Prayer[]>;
  streak(timeZone: string): Promise<Streak>;
  agentSettings(): Promise<AgentSettings>;
  setAgentSettings(change: Partial<Omit<AgentSettings, "model">>): Promise<AgentSettings>;
  apiKeys(): Promise<ApiKey[]>;
  createApiKey(name: string): Promise<ApiKey & { key: string }>;
  revokeApiKey(id: number): Promise<unknown>;
  oauthRequest(id: string): Promise<OAuthRequest>;
  /** Connect the app under `name`, or refuse it with null; then follow `redirect_to`. */
  answerOAuth(id: string, name: string | null): Promise<{ redirect_to: string }>;
  conversations(): Promise<ConversationSummary[]>;
  conversation(id: string): Promise<Conversation>;
  /** Rename a conversation, or archive it so it leaves the list. */
  changeConversation(
    id: string,
    change: { title?: string; archived?: boolean },
  ): Promise<ConversationSummary>;
  sendTurn: typeof sendTurn;
};

/** The server's message for a refused request, such as "Add your OpenRouter key". */
async function explained<T>(call: Promise<T>): Promise<T> {
  try {
    return await call;
  } catch (error) {
    if (error instanceof ApiError && error.detail) throw new Error(error.detail);
    throw error;
  }
}

export const server: Backend = {
  me: () => apiFetch(`/api/me?today=${today()}`, { cache: "no-store" }),
  keepPlace: (at) => explained(apiWrite("/api/reading", { method: "PUT", body: at })),
  chapterHighlights: (book, chapter) =>
    apiFetch(`/api/books/${book}/chapters/${chapter}/highlights`, { cache: "no-store" }),
  highlight: (book, chapter, verses, on) =>
    explained(
      apiWrite(`/api/books/${book}/chapters/${chapter}/highlights`, {
        method: "PUT",
        body: { verses, on },
      }),
    ),
  highlights: () => apiFetch("/api/highlights", { cache: "no-store" }),
  memory: () => apiFetch(`/api/memory?today=${today()}`, { cache: "no-store" }),
  memorize: (verses) =>
    explained(apiWrite("/api/memory", { method: "POST", body: { ...verses, today: today() } })),
  review: (id, result) =>
    explained(
      apiWrite(`/api/memory/${id}/reviews`, { method: "POST", body: { result, today: today() } }),
    ),
  forget: (id) => explained(apiWrite(`/api/memory/${id}`, { method: "DELETE" })),
  setVoice: (voice) => explained(apiWrite("/api/me/voice", { method: "PUT", body: { voice } })),
  saveKey: (key) => explained(apiWrite("/api/me/model-key", { method: "PUT", body: { key } })),
  removeKey: () => explained(apiWrite("/api/me/model-key", { method: "DELETE" })),
  setReminders: (times, timeZone) =>
    explained(
      apiWrite("/api/me/reminders", { method: "PUT", body: { times, time_zone: timeZone } }),
    ),
  createRoutine: (routine) =>
    explained(apiWrite("/api/routines", { method: "POST", body: routine })),
  updateRoutine: (id, routine) =>
    explained(apiWrite(`/api/routines/${id}`, { method: "PUT", body: routine })),
  deleteRoutine: (id) => explained(apiWrite(`/api/routines/${id}`, { method: "DELETE" })),
  signOut: () => apiWrite("/api/auth/logout", { method: "POST" }),
  books: () => apiFetch("/api/books"),
  chapter: (book, chapter) => apiFetch(`/api/books/${book}/chapters/${chapter}`),
  passages: () => apiFetch("/api/passages", { cache: "no-store" }),
  passage: (id) => apiFetch(`/api/passages/${id}`, { cache: "no-store" }),
  choose: (verses) => explained(apiWrite("/api/passages", { method: "POST", body: verses })),
  record: (id) => explained(apiWrite(`/api/passages/${id}/recording`, { method: "POST" })),
  savePrayer: (prayer) => explained(apiWrite("/api/prayers", { method: "POST", body: prayer })),
  prayers: () => apiFetch("/api/prayers", { cache: "no-store" }),
  streak: (timeZone) =>
    apiFetch(`/api/prayers/streak?tz=${encodeURIComponent(timeZone)}`, { cache: "no-store" }),
  agentSettings: () => apiFetch("/api/agent-settings", { cache: "no-store" }),
  setAgentSettings: (change) =>
    explained(apiWrite("/api/agent-settings", { method: "PUT", body: change })),
  apiKeys: () => apiFetch("/api/api-keys", { cache: "no-store" }),
  createApiKey: (name) => explained(apiWrite("/api/api-keys", { method: "POST", body: { name } })),
  revokeApiKey: (id) => explained(apiWrite(`/api/api-keys/${id}`, { method: "DELETE" })),
  oauthRequest: (id) => explained(apiFetch(`/api/oauth/requests/${id}`, { cache: "no-store" })),
  answerOAuth: (id, name) =>
    explained(
      name === null
        ? apiWrite(`/api/oauth/requests/${id}/deny`, { method: "POST" })
        : apiWrite(`/api/oauth/requests/${id}/approve`, { method: "POST", body: { name } }),
    ),
  // The server's most: 50, newest first.
  conversations: () => apiFetch("/api/conversations?limit=50", { cache: "no-store" }),
  conversation: (id) => apiFetch(`/api/conversations/${id}`, { cache: "no-store" }),
  changeConversation: (id, change) =>
    explained(apiWrite(`/api/conversations/${id}`, { method: "PATCH", body: change })),
  sendTurn,
};

/** The person's own date, YYYY-MM-DD, which decides what is due to review. */
export function today(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * For someone who is not signed in: the starter passages already recorded, and nothing
 * that writes. The app hides every way to the rest, which the server refuses anyway.
 */
export const guestServer: Backend = {
  ...server,
  me: async () => ({
    email: "",
    voice: "female",
    model_key_hint: null,
    keys_enabled: false,
    kept: null,
    last_passage: null,
    reading: null,
    memory_due: 0,
    reminder_times: [],
    push_key: null,
    routines: [],
  }),
  passages: async () => [],
  passage: (id) => guestPassage((p) => p.id === id),
  choose: ({ book, chapter, first, last }) => {
    const ref = starters
      .flatMap((g) => g.passages)
      .find(
        (s) => s.book === book && s.chapter === chapter && s.first === first && s.last === last,
      )?.ref;
    return guestPassage((p) => p.reference === ref);
  },
};

async function guestPassage(is: (p: ServerPassage) => boolean): Promise<ServerPassage> {
  const found = (await apiFetch<ServerPassage[]>("/api/guest/passages")).find(is);
  if (!found) throw new Error("This passage is not recorded yet. Choose another.");
  return found;
}

/** A recorded passage as the prayer plays it: phrases placed in its one file. */
export function playable(p: ServerPassage): Passage | null {
  const r = p.recording;
  if (r?.status !== "ready" || !r.audio_url || !r.phrase_times) return null;
  const times = r.phrase_times;
  return {
    id: String(p.id),
    ref: p.reference,
    clip: r.audio_url,
    phrases: p.phrases.map((ph, i) => ({ ...ph, ...times[i] })),
  };
}

/**
 * The passage before it is recorded, with each phrase's length guessed from
 * its letters, so the screen can say how long the prayer will be.
 */
export function estimated(p: ServerPassage): Passage {
  return (
    playable(p) ?? {
      id: String(p.id),
      ref: p.reference,
      clip: "",
      phrases: p.phrases.map((ph) => ({ ...ph, at: 0, dur: 0.4 + ph.text.length * 0.075 })),
    }
  );
}
