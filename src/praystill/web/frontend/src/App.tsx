import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { type ExamenStep, type Passage, alone, clock, examenSteps, starters } from "./content";
import type {
  Backend,
  Me,
  MemoryCard,
  PrayerIn,
  Routine,
  RoutineIn,
  ServerPassage,
  Verse,
  Verses,
} from "./lib/backend";
import { estimated, playable, today } from "./lib/backend";
import { useConfirmedWrite } from "./lib/writes";
import { nextPsalm, offered, partAt } from "./routines";
import {
  ChoosePassage,
  PickVerses,
  SetUpExamen,
  SetUpLectio,
  SetUpWord,
  examenLengths,
  fitted,
  wordLengths,
} from "./screens/BeforeYouPray";
import { AgentsScreen } from "./screens/Agents";
import { Companion } from "./screens/Companion";
import { Examen, GoodNight } from "./screens/Examen";
import { type Guest, Landing } from "./screens/Landing";
import { MemoryHome, Queue } from "./screens/Memory";
import { Opening } from "./screens/Opening";
import { Books, type Chapter, Highlights, Reader } from "./screens/Read";
import { Review } from "./screens/Review";
import { Kept, Lectio, OneWord } from "./screens/Praying";
import {
  Between,
  EditRoutine,
  RoutineDone,
  RoutineList,
  RoutineOnHome,
  RoutineScreen,
  type StepResult,
} from "./screens/Routines";
import { History, SettingsScreen } from "./screens/Settings";
import { usePushLifecycle } from "./lib/push";
import { touch } from "./session/sound";
import {
  type Pace,
  type Scripture,
  type Settings,
  examen,
  examenAtOwnPace,
  layOut,
  lectio,
  oneWord,
} from "./session/timeline";
import { usePlayer } from "./session/usePlayer";

type Place =
  | "opening"
  | "choose"
  | "pick"
  | "lectio"
  | "kept"
  | "word"
  | "examen"
  | "night"
  | "settings"
  | "history"
  | "companion"
  | "agents"
  | "read"
  | "books"
  | "highlights"
  | "memory"
  | "queue"
  | "review"
  | "routines"
  | "routine"
  | "edit"
  | "pause";
/** A routine being prayed: the practice it is on, and what came of each. */
type Run = { routine: Routine; i: number; results: (StepResult | undefined)[]; done: boolean };
const blank: RoutineIn = {
  name: "",
  part: "any",
  off: false,
  skipped_on: null,
  done_on: null,
  steps: [],
};
// Contemplative prayer's passage until another is chosen: short, and about a quieted soul.
const QUIETED = starters.flatMap((g) => g.passages).find((p) => p.ref === "Psalm 131");
const PARTS_OF_DAY: Record<string, number> = { walk: 16.5, morning: 8, midday: 12.5, evening: 18 };
// A prayer ended sooner than this is not saved.
const WORTH_SAVING = 60_000;

export function App({
  backend,
  startAt = "morning",
  shortSilences = true,
  live = false,
  guest,
}: {
  backend: Backend;
  startAt?: "morning" | "evening";
  shortSilences?: boolean;
  /** Show the real day and time on the opening screen. */
  live?: boolean;
  /** Nobody is signed in: open on the landing page, and save nothing. */
  guest?: Guest;
}) {
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: backend.me });
  usePushLifecycle(me.data?.push_key);
  const voice = me.data?.voice ?? "female";

  const [time, setTime] = useState(startAt);
  const [place, setPlace] = useState<Place>("opening");
  const [settings, setSettings] = useState<Settings>({ minutes: 10, bell: "Bowl", every: 2 });
  const [passageId, setPassageId] = useState<number | null>(null);
  const [group, setGroup] = useState<string | null>(null);
  const [kept, setKept] = useState<number | null>(null);
  const [word, setWord] = useState("peace");
  const [scripture, setScripture] = useState<Scripture>("none");
  const [wordPassageId, setWordPassageId] = useState<number | null>(null);
  // Who the passage chooser is choosing for.
  const [choosingFor, setChoosingFor] = useState<"lectio" | "word">("lectio");
  const [hour, setHour] = useState(16.5);
  const [pace, setPace] = useState<Pace>("guided");
  const [stretches, setStretches] = useState(false);
  const [marks, setMarks] = useState<number[]>([]);
  const [chosen, setChosen] = useState<number | null>(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [settingsFrom, setSettingsFrom] = useState<Place>("opening");
  const [agentsFrom, setAgentsFrom] = useState<Place>("settings");
  const [lectioFrom, setLectioFrom] = useState<Place>("choose");
  const [at, setAt] = useState<Chapter>({ book: "JHN", chapter: 1 });
  const [mark, setMark] = useState<number | null>(null);
  const [openAt, setOpenAt] = useState<number | null>(null);
  const [queued, setQueued] = useState<{ sel: Verses; reference: string; verses: Verse[] } | null>(
    null,
  );
  const [reviewing, setReviewing] = useState<MemoryCard[]>([]);
  const [routineId, setRoutineId] = useState<number | null>(null);
  const [editing, setEditing] = useState<(RoutineIn & { id?: number }) | null>(null);
  const [run, setRunState] = useState<Run | null>(null);
  // The player's end and the practice screens read the run as it is now.
  const running = useRef<Run | null>(null);
  const setRun = (r: Run | null) => {
    running.current = r;
    setRunState(r);
  };
  const routines = me.data?.routines ?? [];
  const selected = routines.find((r) => r.id === routineId);
  const read = (chapter: Chapter, verse: number | null = null, marked = false) => {
    setAt(chapter);
    setMark(marked ? verse : null);
    setOpenAt(marked ? null : verse);
    go("read");
  };
  const openSettings = (from: Place) => {
    setSettingsFrom(from);
    go("settings");
  };
  const openAgents = (from: Place) => {
    setAgentsFrom(from);
    go("agents");
  };

  // The passage, read again every few seconds while someone else records it.
  const server = useQuery({
    queryKey: ["passage", passageId, voice],
    queryFn: () => backend.passage(passageId as number),
    enabled: passageId !== null,
    refetchInterval: (q) => (q.state.data?.recording?.status === "recording" ? 3000 : false),
  });
  const ready = server.data ? playable(server.data) : null;
  const passage: Passage | null = server.data ? estimated(server.data) : null;
  const keep = (p: ServerPassage) => queryClient.setQueryData(["passage", p.id, voice], p);

  const pray = useMutation({
    mutationFn: (verses: Verses) => backend.choose(verses),
    onSuccess: (p) => {
      keep(p);
      open(p.id, "read");
    },
  });

  const record = useMutation({
    mutationFn: (id: number) => backend.record(id),
    onSuccess: keep,
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["passages"] }),
  });

  /** Whether a passage can be prayed in your voice, or what recording it needs. */
  const statusOf = (id: number | null, data: ServerPassage | undefined) =>
    data && playable(data)
      ? "ready"
      : (record.isPending && record.variables === id) || data?.recording?.status === "recording"
        ? "recording"
        : !me.data?.keys_enabled
          ? "unavailable"
          : !me.data?.model_key_hint
            ? "needs-key"
            : "new";

  // The passage contemplative prayer opens or closes with.
  const wordServer = useQuery({
    queryKey: ["passage", wordPassageId, voice],
    queryFn: () => backend.passage(wordPassageId as number),
    enabled: wordPassageId !== null,
    refetchInterval: (q) => (q.state.data?.recording?.status === "recording" ? 3000 : false),
  });
  const wordReady = wordServer.data ? playable(wordServer.data) : null;
  const chooseQuieted = useMutation({
    mutationFn: () => {
      if (!QUIETED) throw new Error("Choose a passage.");
      const { book, chapter, first, last } = QUIETED;
      return backend.choose({ book, chapter, first, last });
    },
    onSuccess: (p) => {
      keep(p);
      setWordPassageId(p.id);
    },
  });
  const chooseFor = (who: "lectio" | "word") => {
    setChoosingFor(who);
    setGroup(null);
    go("choose");
  };
  /** A passage chosen for the prayer the chooser was opened for. */
  const chosenPassage = (id: number) => {
    if (choosingFor === "lectio") return open(id);
    setWordPassageId(id);
    go("word");
  };

  // Each prayer is saved once it ends, finished or not.
  const save = useMutation({
    mutationFn: (prayer: PrayerIn) => backend.savePrayer(prayer),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["me"], exact: true });
      queryClient.invalidateQueries({ queryKey: ["prayers"], exact: true });
      queryClient.invalidateQueries({ queryKey: ["streak"], exact: true });
    },
  });
  const started = useRef<{ at: Date; practice: PrayerIn["practice"]; settings: Settings } | null>(
    null,
  );
  const finish = (completed: boolean) => {
    const s = started.current;
    started.current = null;
    if (!s || guest) return;
    const ended = new Date();
    if (!completed && ended.getTime() - s.at.getTime() < WORTH_SAVING) return;
    const lectioParts =
      s.practice === "lectio" && passage
        ? {
            passage_id: Number(passage.id),
            kept_phrase: kept === null ? undefined : passage.phrases[kept].text,
          }
        : {};
    save.mutate({
      practice: s.practice,
      ...lectioParts,
      ...(s.practice === "word" ? { word } : {}),
      // At your own pace there is no chosen length, so keep how long it took.
      minutes:
        s.practice === "examen" && pace === "own"
          ? Math.min(120, Math.max(1, Math.round((ended.getTime() - s.at.getTime()) / 60_000)))
          : s.settings.minutes,
      bell: s.settings.bell,
      every: s.settings.every,
      started_at: s.at.toISOString(),
      ended_at: ended.toISOString(),
      completed,
    });
  };

  const player = usePlayer(() => {
    finish(true);
    if (running.current) return afterStep("prayed");
    setPlace((p) => (p === "lectio" ? "kept" : p === "examen" ? "night" : "opening"));
  });
  const { now } = player;
  const change = (next: Settings) => {
    if (next.bell !== settings.bell) touch.bell(next.bell);
    setSettings(next);
  };
  const go = (to: Place) => {
    player.stop();
    setStarting(false);
    setStartError(null);
    setPlace(to);
  };
  const open = (id: number, from: Place = "choose") => {
    setLectioFrom(from);
    setChoosingFor("lectio");
    setPassageId(id);
    setKept(null);
    record.reset();
    go("lectio");
  };
  const begin = async (
    practice: PrayerIn["practice"],
    plan: Parameters<typeof player.start>[0],
    chosenSettings: Settings,
  ) => {
    setStarting(true);
    setStartError(null);
    started.current = { at: new Date(), practice, settings: chosenSettings };
    save.reset();
    try {
      await player.start(plan, chosenSettings.bell);
    } catch {
      started.current = null;
      setStartError("The prayer could not start. Check your connection and try again.");
    } finally {
      setStarting(false);
    }
  };

  // --- routines ---------------------------------------------------------------
  const putRoutines = (change: (list: Routine[]) => Routine[]) =>
    queryClient.setQueryData<Me>(["me"], (m) => m && { ...m, routines: change(m.routines ?? []) });
  const changeRoutine = useConfirmedWrite({
    write: ({ id, routine }: { id: number; routine: RoutineIn }) =>
      backend.updateRoutine(id, routine),
    queryKey: ["me"],
    apply: (m: Me | undefined, r: Routine) =>
      m && { ...m, routines: (m.routines ?? []).map((x) => (x.id === r.id ? r : x)) },
  });
  const saveRoutine = useMutation({
    mutationFn: ({ id, ...routine }: RoutineIn & { id?: number }) =>
      id === undefined ? backend.createRoutine(routine) : backend.updateRoutine(id, routine),
    onSuccess: (r) => {
      putRoutines((list) =>
        list.some((x) => x.id === r.id) ? list.map((x) => (x.id === r.id ? r : x)) : [...list, r],
      );
      setRoutineId(r.id);
      go("routine");
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["me"], exact: true }),
  });
  const deleteRoutine = useMutation({
    mutationFn: (id: number) => backend.deleteRoutine(id),
    onSuccess: (_, id) => {
      putRoutines((list) => list.filter((x) => x.id !== id));
      go("routines");
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["me"], exact: true }),
  });
  const edit = (routine: RoutineIn & { id?: number }) => {
    saveRoutine.reset();
    deleteRoutine.reset();
    setEditing(routine);
    go("edit");
  };
  const amend = (r: Routine, change: Partial<RoutineIn>) => {
    const { id, ...body } = r;
    changeRoutine.mutate({ id, routine: { ...body, ...change } });
  };

  // The next Psalm for a lectio step, chosen ahead so Begin can start its sound at once.
  const upcoming = run && !run.done ? run.routine.steps.slice(run.i + 1, run.i + 2) : [];
  const wantsPsalm = (place === "routine" ? (selected?.steps ?? []) : upcoming).some(
    (s) => s.practice === "lectio" && s.passage === "next",
  );
  const known = useQuery({
    queryKey: ["passages"],
    queryFn: backend.passages,
    enabled: wantsPsalm && (place === "routine" || place === "pause"),
  });
  const psalm = nextPsalm(me.data?.last_passage?.reference, known.data);
  const nextPassage = useQuery({
    queryKey: ["next-psalm", psalm, voice],
    queryFn: () => backend.choose(psalm),
    enabled: wantsPsalm && known.isFetched && (place === "routine" || place === "pause"),
  });

  /** Start the practice the run is on, with its settings, skipping its setup screen. */
  const startStep = (r: Run) => {
    const step = r.routine.steps[r.i];
    // Memorize first loads today's reviews; until then the pause stays as it was.
    if (step.practice !== "memorize") setRun(r);
    if (step.practice === "word" || step.practice === "examen" || step.practice === "lectio")
      touch.wake();
    if (step.practice === "word") {
      const s = fitted(oneWord(voice), { ...settings, minutes: step.minutes }, wordLengths);
      setWord(step.word);
      setSettings(s);
      go("word");
      begin("word", layOut(oneWord(voice), s, shortSilences), s);
    } else if (step.practice === "examen") {
      const s = fitted(
        examen(voice, step.stretches),
        { ...settings, minutes: step.minutes },
        examenLengths,
      );
      setPace(step.pace);
      setStretches(step.stretches);
      setMarks([]);
      setChosen(null);
      setHour(16.5);
      setSettings(s);
      go("examen");
      begin(
        "examen",
        step.pace === "own"
          ? layOut(examenAtOwnPace(voice, step.stretches), s)
          : layOut(examen(voice, step.stretches), s, shortSilences),
        s,
      );
    } else if (step.practice === "lectio") {
      const p = step.passage === "next" ? nextPassage.data : undefined;
      if (!p) return chooseFor("lectio");
      keep(p);
      open(p.id, "opening");
      const ready = playable(p);
      if (!ready) return;
      const s = fitted(lectio(ready, voice), { ...settings, minutes: step.minutes }, [10, 15, 20]);
      setSettings(s);
      begin("lectio", layOut(lectio(ready, voice), s, shortSilences), s);
    } else if (step.practice === "memorize") {
      setStarting(true);
      queryClient
        .fetchQuery({ queryKey: ["memory"], queryFn: backend.memory, staleTime: 0 })
        .then((m) => {
          setRun(r);
          const cards = step.new ? m.due : m.due.filter((c) => c.reviews > 0);
          if (!cards.length) return afterStep("nothing");
          setReviewing(cards);
          go("review");
        })
        .catch(() => setStartError("Your passages could not be loaded. Try again."))
        .finally(() => setStarting(false));
    } else {
      const at0 = me.data?.reading;
      if (at0) read({ book: at0.book, chapter: at0.chapter }, at0.verse, true);
      else read(at);
    }
  };
  /** A practice in the run has ended: pause before the next, or finish. */
  const afterStep = (result: StepResult) => {
    const r = running.current;
    if (!r) return;
    const results = [...r.results];
    results[r.i] = result;
    const done = r.i >= r.routine.steps.length - 1;
    setRun({ ...r, results, done });
    if (done) finishRun(results);
    go("pause");
  };
  const finishRun = (results: (StepResult | undefined)[]) => {
    const r = running.current;
    const latest = r && routines.find((x) => x.id === r.routine.id);
    if (latest && results.some((x) => x === "prayed" || x === "ended"))
      amend(latest, { done_on: today() });
  };
  /** Leave the practice on screen: in a routine, to the pause; otherwise home. */
  const leave = (result: StepResult) => (running.current ? afterStep(result) : go("opening"));

  // After the third reading, the phrase you kept is heard once more on its own.
  const echoed = useRef(false);
  const inPrayer = now?.cue.step === "Pray" && now.cue.kind === "silence" && place === "lectio";
  const echo = inPrayer && now.into > 1.5;
  useEffect(() => {
    if (!inPrayer) echoed.current = false;
    if (!echo || echoed.current || kept === null || !ready) return;
    echoed.current = true;
    const p = ready.phrases[kept];
    touch.phrase(ready.clip, p.at, p.dur);
  }, [inPrayer, echo, kept, ready]);

  // At your own pace, the guide says its line and then waits for you.
  const waiting =
    place === "examen" && pace === "own" && now?.cue.kind === "silence" && !now.cue.move;
  // biome-ignore lint/correctness/useExhaustiveDependencies: pause once on reaching the wait.
  useEffect(() => {
    if (waiting) player.pause(true);
  }, [waiting]);

  // In a guided examen the light goes to each part of the day as the guide names it.
  const part =
    place === "examen" && pace === "guided" && now ? PARTS_OF_DAY[now.cue.step] : undefined;
  useEffect(() => {
    if (part === undefined) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return setHour(part);
    const t = setInterval(
      () => setHour((h) => (Math.abs(part - h) < 0.05 ? part : h + (part - h) * 0.12)),
      40,
    );
    return () => clearInterval(t);
  }, [part]);

  const controls = {
    paused: player.paused,
    onPause: player.pause,
    onEnd: () => {
      finish(false);
      leave("ended");
    },
    onRing: () => touch.bell(settings.bell, 0.14),
    context: run ? `${run.routine.name} · ${run.i + 1} of ${run.routine.steps.length}` : undefined,
  };
  const saved = guest
    ? "guest"
    : save.isPending
      ? "saving"
      : save.isSuccess
        ? "saved"
        : save.isError
          ? "failed"
          : undefined;

  const nowDate = live ? new Date() : new Date(2026, 0, 5, time === "morning" ? 7 : 18, 40);
  // As on the opening screen: morning light, or the evening's.
  const wallHour = time === "morning" ? 7.4 : 18.4;
  const night = partAt(nowDate) === "night";

  if (place === "routines")
    return (
      <RoutineList
        routines={routines}
        hour={wallHour}
        onOpen={(id) => {
          setRoutineId(id);
          go("routine");
        }}
        onNew={() => edit(blank)}
        onBack={() => go("opening")}
      />
    );

  if (place === "routine" && selected)
    return (
      <RoutineScreen
        routine={selected}
        hour={wallHour}
        starting={starting}
        error={startError}
        onBegin={() => startStep({ routine: selected, i: 0, results: [], done: false })}
        onBack={() => go("opening")}
        onAll={() => go("routines")}
        onEdit={() => edit(selected)}
      />
    );

  if (place === "edit" && editing)
    return (
      <EditRoutine
        key={editing.id ?? "new"}
        routine={editing}
        hour={wallHour}
        saving={saveRoutine.isPending || deleteRoutine.isPending}
        error={saveRoutine.error?.message ?? deleteRoutine.error?.message ?? null}
        onSave={(r) => saveRoutine.mutate({ ...r, id: editing.id })}
        onDelete={
          editing.id === undefined ? undefined : () => deleteRoutine.mutate(editing.id as number)
        }
        onCancel={() => go(editing.id === undefined ? "routines" : "routine")}
      />
    );

  if (place === "pause" && run) {
    const step = run.routine.steps[run.i];
    const result = run.results[run.i];
    const prayer =
      step.practice === "lectio" || step.practice === "word" || step.practice === "examen";
    const phrase = kept !== null && passage ? alone(passage.phrases[kept].text) : null;
    const said =
      result === "ended"
        ? "You stopped early."
        : result === "nothing"
          ? "Nothing to review today."
          : step.practice === "lectio"
            ? (phrase ?? "You kept this passage in silence.")
            : step.practice === "word"
              ? "Be still."
              : step.practice === "examen"
                ? marks.length
                  ? `You marked ${new Intl.ListFormat("en-US").format(marks.map(clock))}.`
                  : "You looked back on the day with God."
                : step.practice === "memorize"
                  ? "Your reviews are saved."
                  : "Your place is kept.";
    const stepSaved = prayer && (result === "prayed" || result === "ended") ? saved : undefined;
    if (run.done) {
      const lectioPrayed = run.routine.steps.some(
        (s, i) => s.practice === "lectio" && run.results[i] === "prayed",
      );
      return (
        <RoutineDone
          routine={run.routine}
          results={run.results}
          night={night}
          kept={lectioPrayed ? phrase : null}
          saved={stepSaved}
          onDone={() => {
            setRun(null);
            go("opening");
          }}
        />
      );
    }
    return (
      <Between
        routine={run.routine}
        at={run.i}
        said={said}
        saved={stepSaved}
        skipped={result === "skipped"}
        light={
          step.practice === "lectio" || step.practice === "word"
            ? { through: 1 }
            : { hour: wallHour }
        }
        starting={starting}
        error={startError}
        onGoOn={() => startStep({ ...run, i: run.i + 1 })}
        onEnd={() => {
          setRun({ ...run, done: true });
          finishRun(run.results);
        }}
        onSkip={() => {
          const results = [...run.results];
          results[run.i + 1] = "skipped";
          const done = run.i + 1 >= run.routine.steps.length - 1;
          setRun({ ...run, i: run.i + 1, results, done });
          if (done) finishRun(results);
        }}
      />
    );
  }

  if (place === "settings")
    return (
      <SettingsScreen
        backend={backend}
        me={me.data}
        onBack={() => go(settingsFrom)}
        onAgents={() => openAgents("settings")}
      />
    );

  if (place === "agents") return <AgentsScreen backend={backend} onBack={() => go(agentsFrom)} />;

  if (place === "companion")
    return (
      <Companion
        backend={backend}
        me={me.data}
        onPray={(id) => {
          setGroup(null);
          open(id);
        }}
        onBack={() => go("opening")}
        onAgents={() => openAgents("companion")}
        onSettings={() => openSettings("companion")}
      />
    );

  if (place === "read")
    return (
      <Reader
        backend={backend}
        at={at}
        mark={mark}
        openAt={openAt}
        onChapter={(next) => {
          setAt(next);
          setMark(null);
          setOpenAt(null);
        }}
        onBooks={() => go("books")}
        onMemorize={(sel, reference, verses) => {
          setQueued({ sel, reference, verses });
          go("queue");
        }}
        onPray={(sel) => pray.mutate(sel)}
        praying={pray.isPending}
        prayError={pray.error?.message ?? null}
        backLabel={run ? "Done" : "Back"}
        onBack={() => leave("prayed")}
      />
    );

  if (place === "books")
    return (
      <Books
        backend={backend}
        at={at}
        onOpen={(c) => read(c)}
        onHighlights={() => go("highlights")}
        onBack={() => go("read")}
      />
    );

  if (place === "highlights")
    return (
      <Highlights
        backend={backend}
        onOpen={(c, verse) => read(c, verse)}
        onBack={() => go("books")}
      />
    );

  if (place === "queue" && queued)
    return (
      <Queue
        backend={backend}
        {...queued}
        onLearn={(cards) => {
          setReviewing(cards);
          go("review");
        }}
        onMemory={() => go("memory")}
        onBack={() => go("read")}
      />
    );

  if (place === "memory")
    return (
      <MemoryHome
        backend={backend}
        onBegin={(cards) => {
          setReviewing(cards);
          go("review");
        }}
        onRead={(item) => read({ book: item.book, chapter: item.chapter }, item.first)}
        onAdd={() => go("read")}
        onBack={() => go("opening")}
      />
    );

  if (place === "review" && reviewing.length)
    return (
      <Review
        backend={backend}
        cards={reviewing}
        homeLabel={run ? "Go on" : "Home"}
        onStop={() => (run ? leave("ended") : go("memory"))}
        onHome={() => leave("prayed")}
      />
    );

  if (place === "history") return <History backend={backend} onBack={() => go("opening")} />;

  if (place === "choose")
    return (
      <ChoosePassage
        backend={backend}
        group={group}
        onGroup={setGroup}
        practice={choosingFor === "word" ? "Contemplative prayer" : undefined}
        onBack={() => (choosingFor === "word" ? go("word") : leave("skipped"))}
        onOther={guest ? undefined : () => go("pick")}
        onChoose={chosenPassage}
        onChosen={(p) => {
          keep(p);
          chosenPassage(p.id);
        }}
      />
    );

  if (place === "pick")
    return (
      <PickVerses
        backend={backend}
        practice={choosingFor === "word" ? "Contemplative prayer" : undefined}
        onBack={() => go("choose")}
        onChosen={(p) => {
          keep(p);
          chosenPassage(p.id);
        }}
      />
    );

  if (place === "lectio" && now && ready)
    return (
      <Lectio
        passage={ready}
        {...now}
        kept={kept}
        onKeep={(i) => setKept(kept === i ? null : i)}
        {...controls}
      />
    );

  if (place === "lectio") {
    return (
      <SetUpLectio
        passage={passage}
        settings={settings}
        status={statusOf(passageId, server.data)}
        voice={voice}
        starting={starting}
        error={
          record.error?.message ??
          startError ??
          (server.isError ? "This passage could not be opened." : null)
        }
        onChange={change}
        onBack={() => (lectioFrom === "opening" ? leave("skipped") : go(lectioFrom))}
        onSettings={() => openSettings("lectio")}
        onRecord={() => passageId !== null && record.mutate(passageId)}
        onBegin={() => {
          if (!ready) return;
          touch.wake();
          setKept(null);
          const s = fitted(lectio(ready, voice), settings, [10, 15, 20]);
          begin("lectio", layOut(lectio(ready, voice), s, shortSilences), s);
        }}
      />
    );
  }

  if (place === "kept" && passage)
    return <Kept passage={passage} kept={kept} saved={saved} onDone={() => go("opening")} />;

  if (place === "word") {
    const reads = scripture !== "none";
    return now ? (
      <OneWord word={word} passage={reads ? wordReady : null} {...now} {...controls} />
    ) : (
      <SetUpWord
        word={word}
        settings={settings}
        scripture={scripture}
        passage={wordServer.data ? estimated(wordServer.data) : null}
        status={statusOf(wordPassageId, wordServer.data)}
        voice={voice}
        starting={starting}
        error={
          (reads &&
            ((record.variables === wordPassageId ? record.error?.message : undefined) ??
              chooseQuieted.error?.message ??
              (wordServer.isError ? "This passage could not be opened." : null))) ||
          startError
        }
        onWord={setWord}
        onChange={change}
        onScripture={(s) => {
          setScripture(s);
          if (s !== "none" && wordPassageId === null && !chooseQuieted.isPending)
            chooseQuieted.mutate();
        }}
        onPassage={() => chooseFor("word")}
        onRecord={() => wordPassageId !== null && record.mutate(wordPassageId)}
        onSettings={() => openSettings("word")}
        onBack={() => leave("skipped")}
        onBegin={() => {
          if (reads && !wordReady) return;
          touch.wake();
          const cues = oneWord(voice, wordReady, scripture);
          const s = fitted(cues, settings, wordLengths);
          begin("word", layOut(cues, s, shortSilences), s);
        }}
      />
    );
  }

  if (place === "examen" && !now)
    return (
      <SetUpExamen
        pace={pace}
        stretches={stretches}
        onStretches={setStretches}
        settings={settings}
        voice={voice}
        starting={starting}
        error={startError}
        onPace={setPace}
        onChange={change}
        onBack={() => leave("skipped")}
        onBegin={() => {
          touch.wake();
          setMarks([]);
          setChosen(null);
          setHour(16.5);
          const s = fitted(examen(voice, stretches), settings, examenLengths);
          const plan =
            pace === "own"
              ? layOut(examenAtOwnPace(voice, stretches), s)
              : layOut(examen(voice, stretches), s, shortSilences);
          begin("examen", plan, s);
        }}
      />
    );

  if (place === "examen" && now) {
    const at = now.cue.step;
    const step = (at in PARTS_OF_DAY ? "walk" : at === "night" ? "ahead" : at) as ExamenStep;
    const i = examenSteps.findIndex((s) => s.id === step);
    const jump = (to: string) => {
      const cue = player.timeline?.cues.find((c) => c.step === to);
      if (cue) player.seek(cue.start);
    };
    const quarter = Math.round(hour * 4) / 4;
    return (
      <Examen
        step={step}
        pace={pace}
        part={at === "morning" || at === "midday" || at === "evening" ? at : undefined}
        moving={now.cue.move}
        paused={controls.paused}
        onPause={controls.onPause}
        onEnd={controls.onEnd}
        hour={quarter}
        marks={marks}
        chosen={chosen}
        onHour={setHour}
        onMark={() => {
          setHour(quarter);
          setMarks((m) =>
            m.includes(quarter)
              ? m.filter((x) => x !== quarter)
              : [...m, quarter].sort((a, b) => a - b),
          );
        }}
        onPick={setChosen}
        onBack={() => {
          if (i) return jump(examenSteps[i - 1].id);
          finish(false);
          leave("ended");
        }}
        onNext={() => {
          // During a stretch, Next goes on to the step's question.
          const question = player.timeline?.cues.find((c) => c.step === at && !c.move);
          if (now.cue.move && question) return player.seek(question.start);
          if (i < 4) return jump(examenSteps[i + 1].id);
          // The guide's own Amen, then the bell. Pressing again skips them.
          if (at !== "night") return jump("night");
          finish(true);
          if (running.current) return afterStep("prayed");
          go("night");
        }}
      />
    );
  }

  if (place === "night")
    return (
      <GoodNight
        marks={marks}
        saved={saved}
        now={live ? new Date() : undefined}
        onDone={() => {
          setTime("evening");
          go("opening");
        }}
      />
    );

  const choosePractice = (p: PrayerIn["practice"]) => {
    if (p === "lectio") return chooseFor("lectio");
    go(p);
  };
  if (guest) return <Landing {...guest} onChoose={choosePractice} />;

  const home = offered(routines, nowDate);
  const keptAt = me.data?.kept ? new Date(me.data.kept.at) : null;
  const keptToday = keptAt && keptAt.toDateString() === new Date().toDateString();
  return (
    <Opening
      time={time}
      kept={keptToday ? me.data?.kept?.phrase : undefined}
      keptWhen={keptAt ? partOfDay(keptAt) : undefined}
      passage={me.data?.last_passage?.reference ?? "choose a passage"}
      now={live ? new Date() : undefined}
      onSettings={() => openSettings("opening")}
      onHistory={() => go("history")}
      onCompanion={() => go("companion")}
      reading={me.data?.reading?.reference ?? "John 1"}
      due={me.data?.memory_due ?? 0}
      onRead={() => {
        const r = me.data?.reading;
        if (r) read({ book: r.book, chapter: r.chapter }, r.verse, true);
        else read(at);
      }}
      onMemorize={() => go("memory")}
      onChoose={choosePractice}
      routine={
        <RoutineOnHome
          routine={home}
          today={today()}
          busy={changeRoutine.isPending}
          onOpen={() => {
            if (!home) return;
            setRoutineId(home.id);
            go("routine");
          }}
          onSkip={() => home && amend(home, { skipped_on: today() })}
          onUndo={() => home && amend(home, { skipped_on: null })}
          onAll={() => go("routines")}
        />
      }
    />
  );
}

const partOfDay = (d: Date) =>
  d.getHours() < 12 ? "this morning" : d.getHours() < 17 ? "this afternoon" : "this evening";
