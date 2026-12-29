import type { Passage, Voice } from "../content";
import type { BellName } from "../session/timeline";
import { ApiError, apiFetch, apiWrite } from "./api";

export type Book = { code: string; name: string; common_name: string; chapters: number };
export type Verse = { verse: number; text: string };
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
};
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

/** Everything the app asks of the server. Storybook and tests pass a fake. */
export type Backend = {
  me(): Promise<Me>;
  setVoice(voice: Voice): Promise<unknown>;
  saveKey(key: string): Promise<unknown>;
  removeKey(): Promise<unknown>;
  signOut(): Promise<unknown>;
  books(): Promise<Book[]>;
  chapter(book: string, chapter: number): Promise<Verse[]>;
  passages(): Promise<PassageSummary[]>;
  passage(id: number): Promise<ServerPassage>;
  choose(verses: {
    book: string;
    chapter: number;
    first: number;
    last: number;
  }): Promise<ServerPassage>;
  record(id: number): Promise<ServerPassage>;
  savePrayer(prayer: PrayerIn): Promise<Prayer>;
  prayers(): Promise<Prayer[]>;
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
  me: () => apiFetch("/api/me", { cache: "no-store" }),
  setVoice: (voice) => explained(apiWrite("/api/me/voice", { method: "PUT", body: { voice } })),
  saveKey: (key) => explained(apiWrite("/api/me/model-key", { method: "PUT", body: { key } })),
  removeKey: () => explained(apiWrite("/api/me/model-key", { method: "DELETE" })),
  signOut: () => apiWrite("/api/auth/logout", { method: "POST" }),
  books: () => apiFetch("/api/books"),
  chapter: (book, chapter) => apiFetch(`/api/books/${book}/chapters/${chapter}`),
  passages: () => apiFetch("/api/passages", { cache: "no-store" }),
  passage: (id) => apiFetch(`/api/passages/${id}`, { cache: "no-store" }),
  choose: (verses) => explained(apiWrite("/api/passages", { method: "POST", body: verses })),
  record: (id) => explained(apiWrite(`/api/passages/${id}/recording`, { method: "POST" })),
  savePrayer: (prayer) => explained(apiWrite("/api/prayers", { method: "POST", body: prayer })),
  prayers: () => apiFetch("/api/prayers", { cache: "no-store" }),
};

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
