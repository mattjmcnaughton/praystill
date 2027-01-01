import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Screen } from "../Wall";
import { type Passage, type Voice, starters } from "../content";
import type { Backend, ServerPassage } from "../lib/backend";
import {
  type BellName,
  type Cue,
  type Pace,
  type Scripture,
  type Settings,
  examen,
  layOut,
  lectio,
  oneWord,
  silenceIn,
} from "../session/timeline";
import { Bar, BarButton, Button, Choice, Heading, Note, Row, Select, Top } from "../ui";

const offered = new Set(starters.flatMap((g) => g.passages.map((p) => p.ref)));

/**
 * Collections of well-known passages, others already recorded, and a way to choose any verses.
 * `group` is the collection that is open.
 */
export function ChoosePassage({
  backend,
  group = null,
  onGroup,
  onChoose,
  onChosen,
  onOther,
  onBack,
  practice = "Lectio divina",
}: {
  backend: Backend;
  group?: string | null;
  onGroup?: (name: string | null) => void;
  onChoose?: (id: number) => void;
  onChosen?: (p: ServerPassage) => void;
  /** Choose any verses. Left out for guests, who pray only with what is recorded. */
  onOther?: () => void;
  onBack?: () => void;
  /** The prayer the passage is for, named at the top. */
  practice?: string;
}) {
  const list = useQuery({ queryKey: ["passages"], queryFn: backend.passages });
  const choose = useMutation({ mutationFn: backend.choose, onSuccess: onChosen });
  const others = list.data?.filter((p) => !offered.has(p.reference)) ?? [];
  const open = starters.find((g) => g.name === group);
  // Long lists scroll, and fade at the foot to show there is more.
  const scroll =
    "-mx-8 max-h-[66dvh] min-h-0 overflow-y-auto px-8 pb-8 [mask-image:linear-gradient(#000_calc(100%-2rem),transparent)] wide:mx-0 wide:px-0";

  if (open)
    return (
      <Screen light={{ hour: 7.4 }}>
        <Top left={practice} />
        <Heading>{open.name}</Heading>
        <div className="space min-h-6 flex-1" />
        <div key={open.name} className={scroll}>
          {open.passages.map(({ title, ref, ...verses }) => (
            <Row
              key={ref}
              title={title}
              note={ref}
              onClick={() => !choose.isPending && choose.mutate(verses)}
            />
          ))}
        </div>
        {choose.isError && <Note alert>{choose.error.message}</Note>}
        <Bar>
          <BarButton onClick={() => onGroup?.(null)}>Back</BarButton>
        </Bar>
      </Screen>
    );

  return (
    <Screen light={{ hour: 7.4 }}>
      <Top left={practice} />
      <Heading>Choose a passage</Heading>
      <div className="space flex-1" />
      {list.isError && <Note alert>The passages already recorded could not be loaded.</Note>}
      <div className={scroll}>
        {starters.map((g) => (
          <Row
            key={g.name}
            title={g.name}
            note={`${g.passages.length} passages`}
            onClick={() => onGroup?.(g.name)}
          />
        ))}
        {onOther && <Row title="Another passage" note="any verses" onClick={onOther} />}
        {others.map((p) => (
          <Row
            key={p.id}
            title={p.reference}
            note={p.ready ? "saved" : "new voice"}
            onClick={() => onChoose?.(p.id)}
          />
        ))}
      </div>
      <Bar>
        <BarButton onClick={onBack}>Back</BarButton>
      </Bar>
    </Screen>
  );
}

const MAX_VERSES = 12;

/** Any verses of the Berean Standard Bible, up to twelve at a time. */
export function PickVerses({
  backend,
  onChosen,
  onBack,
  practice = "Lectio divina",
}: {
  backend: Backend;
  onChosen?: (p: ServerPassage) => void;
  onBack?: () => void;
  practice?: string;
}) {
  const [book, setBook] = useState("PSA");
  const [chapter, setChapter] = useState(23);
  const [range, setRange] = useState<[number, number]>([1, 3]);
  const books = useQuery({
    queryKey: ["books"],
    queryFn: backend.books,
    staleTime: Number.POSITIVE_INFINITY,
  });
  const verses = useQuery({
    queryKey: ["chapter", book, chapter],
    queryFn: () => backend.chapter(book, chapter),
    staleTime: Number.POSITIVE_INFINITY,
  });
  const choose = useMutation({ mutationFn: backend.choose, onSuccess: onChosen });

  const chapters = books.data?.find((b) => b.code === book)?.chapters ?? 1;
  const count = verses.data?.length ?? 0;
  const [first, last] = range;
  const shown = verses.data?.filter((v) => v.verse >= first && v.verse <= last) ?? [];
  const numbers = (from: number, to: number) =>
    Array.from({ length: Math.max(0, to - from + 1) }, (_, i): [number, string] => [
      from + i,
      String(from + i),
    ]);

  return (
    <Screen light={{ hour: 7.5 }}>
      <Top left={practice} />
      <Heading>Choose verses</Heading>
      <div className="mt-5 min-h-0 flex-1 overflow-y-auto text-[17px] leading-[1.45] wide:mt-8 wide:max-w-[min(620px,calc(100%-460px))] wide:text-[21px]">
        {verses.isError && <Note alert>This chapter could not be loaded.</Note>}
        {shown.map((v) => (
          <p key={v.verse} className="mb-2">
            <sup className="mr-1 text-[12px] text-dim">{v.verse}</sup>
            {v.text}
          </p>
        ))}
      </div>
      <div className="side">
        <div className="mt-3">
          <Select
            label="Book"
            options={books.data?.map((b) => [b.code, b.common_name]) ?? [["PSA", "Psalms"]]}
            value={book}
            onChange={(b) => {
              setBook(b);
              setChapter(1);
              setRange([1, 1]);
            }}
          />
          <Select
            label="Chapter"
            options={numbers(1, chapters)}
            value={chapter}
            onChange={(c) => {
              setChapter(c);
              setRange([1, 1]);
            }}
          />
          <Select
            label="From verse"
            options={numbers(1, count || 1)}
            value={first}
            disabled={!count}
            onChange={(f) => setRange([f, Math.min(Math.max(f, last), f + MAX_VERSES - 1)])}
          />
          <Select
            label="To verse"
            options={numbers(first, Math.min(count || first, first + MAX_VERSES - 1))}
            value={last}
            disabled={!count}
            onChange={(l) => setRange([first, l])}
          />
        </div>
        {choose.isError && <Note alert>{choose.error.message}</Note>}
        <div className="mt-3">
          <Button
            disabled={!shown.length || choose.isPending}
            onClick={() => choose.mutate({ book, chapter, first, last })}
          >
            {choose.isPending ? "Opening…" : "Pray with these verses"}
          </Button>
        </div>
        <Bar>
          <BarButton onClick={onBack}>Back</BarButton>
        </Bar>
      </div>
    </Screen>
  );
}

const bells: [BellName, string][] = [
  ["Bowl", "bowl"],
  ["Chapel", "chapel"],
  ["Handbell", "handbell"],
];

const fits = (cues: Cue[], minutes: number, settings: Settings) => {
  try {
    layOut(cues, { ...settings, minutes });
    return true;
  } catch {
    return false;
  }
};

/** The settings with the shortest length the spoken parts fit, if the chosen one is too short. */
export function fitted(cues: Cue[], settings: Settings, lengths: number[]): Settings {
  if (fits(cues, settings.minutes, settings)) return settings;
  const minutes = lengths.find((n) => fits(cues, n, settings)) ?? lengths[lengths.length - 1];
  return { ...settings, minutes };
}

function Settle({
  cues,
  settings: chosen,
  lengths,
  onChange,
}: {
  cues: Cue[];
  settings: Settings;
  lengths: number[];
  onChange?: (s: Settings) => void;
}) {
  const settings = fitted(cues, chosen, lengths);
  const plan = layOut(cues, settings);
  const minutes = Math.round(silenceIn(plan) / 60);
  const rung = plan.sounds.filter((s) => "bell" in s).length;
  const set = (change: Partial<Settings>) => onChange?.({ ...settings, ...change });
  return (
    <>
      <p className="mb-2 text-[15px]">
        About {minutes} minute{minutes === 1 ? "" : "s"} of silence, {rung} bells.
      </p>
      <Choice
        label="Minutes"
        options={lengths.filter((n) => fits(cues, n, settings)).map((n) => [n, String(n)])}
        value={settings.minutes}
        onChange={(minutes) => set({ minutes })}
      />
      <Choice
        label="Bell"
        options={bells}
        value={settings.bell}
        onChange={(bell) => set({ bell })}
      />
      {cues.some((c) => c.kind === "silence" && c.bells) && (
        <Choice
          label="In silence"
          options={[
            [0, "no bell"],
            [2, "every 2"],
            [5, "every 5"],
          ]}
          value={settings.every}
          onChange={(every) => set({ every })}
        />
      )}
    </>
  );
}

/**
 * - `ready`: recorded in your voice.
 * - `new`: never recorded in your voice; recording it spends your OpenRouter key once.
 * - `recording`: its one recording is being made, by you or someone else.
 * - `needs-key`: new, and you have not added an OpenRouter key.
 * - `unavailable`: new, and this server cannot store keys.
 */
export type RecordStatus = "ready" | "new" | "recording" | "needs-key" | "unavailable";

/**
 * What a passage's recording allows: Begin once it is heard in your voice, otherwise the way to
 * record it once.
 */
function Recorded({
  passage,
  status,
  voice,
  starting,
  error,
  onRecord,
  onBegin,
  onSettings,
}: {
  passage: Passage | null;
  status: RecordStatus;
  voice: Voice;
  starting: boolean;
  error?: string | null;
  onRecord?: () => void;
  onBegin?: () => void;
  onSettings?: () => void;
}) {
  const reader = voice === "female" ? "the woman’s voice" : "the man’s voice";
  const letters = passage?.phrases.reduce((n, p) => n + p.text.length + 4, 0) ?? 0;
  const cents = Math.max(1, Math.round(letters * 0.008));
  return (
    <>
      {status === "new" && (
        <Note>
          Not yet heard in {reader}. Recording it once costs about {cents}¢ from your OpenRouter
          key, then it is saved for everyone.
        </Note>
      )}
      {status === "needs-key" && (
        <Note>New passages are recorded once, with your own OpenRouter key.</Note>
      )}
      {status === "unavailable" && <Note>New passages cannot be recorded on this server yet.</Note>}
      {error && <Note alert>{error}</Note>}
      <div className="mt-3">
        {status === "ready" && (
          <Button onClick={onBegin} disabled={starting}>
            {starting ? "Preparing the prayer…" : "Begin"}
          </Button>
        )}
        {status === "recording" && <Button disabled>Recording this passage once</Button>}
        {status === "new" && <Button onClick={onRecord}>Record this passage</Button>}
        {status === "needs-key" && <Button onClick={onSettings}>Add your OpenRouter key</Button>}
        {status === "unavailable" && <Button disabled>Begin</Button>}
      </div>
    </>
  );
}

export function SetUpLectio({
  passage,
  settings,
  status = "ready",
  voice = "female",
  starting = false,
  error,
  onChange,
  onRecord,
  onBegin,
  onBack,
  onSettings,
}: {
  passage: Passage | null;
  settings: Settings;
  status?: RecordStatus;
  voice?: Voice;
  starting?: boolean;
  error?: string | null;
  onChange?: (s: Settings) => void;
  onRecord?: () => void;
  onBegin?: () => void;
  onBack?: () => void;
  onSettings?: () => void;
}) {
  return (
    <Screen light={{ hour: 7.6 }}>
      <Top left="Lectio divina" />
      <Heading>{passage?.ref ?? "…"}</Heading>
      <p className="mt-3 max-w-[270px] text-[17px] leading-snug wide:mt-5 wide:max-w-[480px] wide:text-[21px]">
        Four readings, each with a different way to listen.
      </p>
      <div className="space flex-1" />
      {passage && (
        <Settle
          cues={lectio(passage, voice)}
          settings={settings}
          lengths={[10, 15, 20]}
          onChange={onChange}
        />
      )}
      <Recorded
        passage={passage}
        status={status}
        voice={voice}
        starting={starting}
        error={error}
        onRecord={onRecord}
        onBegin={onBegin}
        onSettings={onSettings}
      />
      <Bar>
        <BarButton onClick={onBack}>Back</BarButton>
      </Bar>
    </Screen>
  );
}

/** Words of the Christian contemplative tradition: names of God, scripture's own Aramaic, and the plain words of The Cloud of Unknowing. */
export const words = [
  "Jesus",
  "Abba",
  "Spirit",
  "God",
  "love",
  "peace",
  "mercy",
  "grace",
  "yes",
  "Maranatha",
];
export const wordLengths = [1, 5, 10, 15, 20, 30];

export const scriptures: [Scripture, string][] = [
  ["none", "none"],
  ["begin", "begin"],
  ["end", "end"],
  ["both", "both"],
];

/**
 * `scripture` is where a passage is read; `passage` is that passage, once it has loaded, and
 * `status` its recording in your voice.
 */
export function SetUpWord({
  word,
  settings,
  scripture = "none",
  passage = null,
  status = "ready",
  voice = "female",
  starting = false,
  error,
  onWord,
  onChange,
  onScripture,
  onPassage,
  onRecord,
  onSettings,
  onBegin,
  onBack,
}: {
  word: string;
  settings: Settings;
  scripture?: Scripture;
  passage?: Passage | null;
  status?: RecordStatus;
  voice?: Voice;
  starting?: boolean;
  error?: string | null;
  onWord?: (w: string) => void;
  onChange?: (s: Settings) => void;
  onScripture?: (s: Scripture) => void;
  /** Choose another passage. */
  onPassage?: () => void;
  onRecord?: () => void;
  onSettings?: () => void;
  onBegin?: () => void;
  onBack?: () => void;
}) {
  const reads = scripture !== "none";
  const noted = (reads && status !== "ready" && status !== "recording") || !!error;
  return (
    <Screen light={{ hour: 9 }}>
      <Top left="Contemplative prayer" />
      {/* A phone as short as an iPhone SE needs the room for the choices below. */}
      <p className="mt-16 text-[52px] font-light leading-none tracking-[-0.02em] [@media(max-height:720px)]:mt-3 [@media(max-height:720px)]:text-[42px] wide:text-[96px]">
        {word}
      </p>
      {reads && (
        <p className="mt-3 text-[17px] [@media(max-height:720px)]:mt-1 wide:mt-5 wide:text-[21px]">
          with{" "}
          <button
            type="button"
            onClick={onPassage}
            className="-my-3 py-3 font-semibold underline decoration-[1.5px] underline-offset-[6px]"
          >
            {passage?.ref ?? "…"}
          </button>
        </p>
      )}
      <div className="space flex-1" />
      {/* Fits an iPhone SE. A note below makes the choices scroll, fading at the foot. */}
      <div
        className={`min-h-0 overflow-y-auto ${noted ? "pb-4 [mask-image:linear-gradient(#000_calc(100%-3rem),transparent)]" : ""}`}
      >
        <Settle
          cues={oneWord(voice, passage, scripture)}
          settings={settings}
          lengths={wordLengths}
          onChange={onChange}
        />
        <Choice label="Word" options={words.map((w) => [w, w])} value={word} onChange={onWord} />
        <Choice label="Scripture" options={scriptures} value={scripture} onChange={onScripture} />
      </div>
      <Recorded
        passage={passage}
        status={reads ? status : "ready"}
        voice={voice}
        starting={starting || (reads && !passage)}
        error={error}
        onRecord={onRecord}
        onBegin={onBegin}
        onSettings={onSettings}
      />
      <Bar>
        <BarButton onClick={onBack}>Back</BarButton>
      </Bar>
    </Screen>
  );
}

export const examenLengths = [5, 10, 15];

export function SetUpExamen({
  pace,
  stretches = false,
  settings,
  voice = "female",
  starting = false,
  error,
  onPace,
  onStretches,
  onChange,
  onBegin,
  onBack,
}: {
  pace: Pace;
  stretches?: boolean;
  settings: Settings;
  voice?: Voice;
  starting?: boolean;
  error?: string | null;
  onPace?: (p: Pace) => void;
  onStretches?: (on: boolean) => void;
  onChange?: (s: Settings) => void;
  onBegin?: () => void;
  onBack?: () => void;
}) {
  return (
    <Screen light={{ hour: 18.2 }}>
      <Top left="Examen" />
      <Heading>Look back on the day with God</Heading>
      <p className="mt-3 max-w-[290px] text-[17px] leading-snug wide:mt-5 wide:max-w-[480px] wide:text-[21px]">
        {pace === "guided"
          ? "The guide reads each of the five steps and moves on by itself. Close your eyes and listen."
          : "The guide reads each of the five steps, then waits. Move the light through your day and go on when you are ready."}
      </p>
      <div className="space flex-1" />
      {pace === "guided" && (
        <Settle
          cues={examen(voice, stretches)}
          settings={settings}
          lengths={examenLengths}
          onChange={onChange}
        />
      )}
      {pace === "own" && (
        <Choice
          label="Bell"
          options={bells}
          value={settings.bell}
          onChange={(bell) => onChange?.({ ...settings, bell })}
        />
      )}
      <Choice
        label="Pace"
        options={[
          ["guided", "hands-free"],
          ["own", "at my own pace"],
        ]}
        value={pace}
        onChange={onPace}
      />
      <Choice
        label="Body"
        options={[
          ["still", "at rest"],
          ["stretch", "gentle stretches"],
        ]}
        value={stretches ? "stretch" : "still"}
        onChange={(body) => onStretches?.(body === "stretch")}
      />
      {error && <Note alert>{error}</Note>}
      <div className="mt-3">
        <Button onClick={onBegin} disabled={starting}>
          {starting ? "Preparing the prayer…" : "Begin"}
        </Button>
      </div>
      <Bar>
        <BarButton onClick={onBack}>Back</BarButton>
      </Bar>
    </Screen>
  );
}
