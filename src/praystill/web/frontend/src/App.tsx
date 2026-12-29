import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { type ExamenStep, type Passage, examenSteps } from "./content";
import type { Backend, MemoryCard, PrayerIn, ServerPassage, Verse, Verses } from "./lib/backend";
import { estimated, playable } from "./lib/backend";
import {
  ChoosePassage,
  PickVerses,
  SetUpExamen,
  SetUpLectio,
  SetUpWord,
  examenLengths,
  fitted,
  words,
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
import { History, SettingsScreen } from "./screens/Settings";
import { usePushLifecycle } from "./lib/push";
import { touch } from "./session/sound";
import {
  type Pace,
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
  | "review";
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
  const [word, setWord] = useState(words[1]);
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
      go("opening");
    },
    onRing: () => touch.bell(settings.bell, 0.14),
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
        onBack={() => go("opening")}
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
        onStop={() => go("memory")}
        onHome={() => go("opening")}
      />
    );

  if (place === "history") return <History backend={backend} onBack={() => go("opening")} />;

  if (place === "choose")
    return (
      <ChoosePassage
        backend={backend}
        group={group}
        onGroup={setGroup}
        onBack={() => go("opening")}
        onOther={guest ? undefined : () => go("pick")}
        onChoose={open}
        onChosen={(p) => {
          keep(p);
          open(p.id);
        }}
      />
    );

  if (place === "pick")
    return (
      <PickVerses
        backend={backend}
        onBack={() => go("choose")}
        onChosen={(p) => {
          keep(p);
          open(p.id);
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
    const status = ready
      ? "ready"
      : record.isPending || server.data?.recording?.status === "recording"
        ? "recording"
        : !me.data?.keys_enabled
          ? "unavailable"
          : !me.data?.model_key_hint
            ? "needs-key"
            : "new";
    return (
      <SetUpLectio
        passage={passage}
        settings={settings}
        status={status}
        voice={voice}
        starting={starting}
        error={
          record.error?.message ??
          startError ??
          (server.isError ? "This passage could not be opened." : null)
        }
        onChange={change}
        onBack={() => go(lectioFrom)}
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

  if (place === "word")
    return now ? (
      <OneWord word={word} {...now} {...controls} />
    ) : (
      <SetUpWord
        word={word}
        settings={settings}
        voice={voice}
        starting={starting}
        error={startError}
        onWord={setWord}
        onChange={change}
        onBack={() => go("opening")}
        onBegin={() => {
          touch.wake();
          const s = fitted(oneWord(voice), settings, [10, 20, 30]);
          begin("word", layOut(oneWord(voice), s, shortSilences), s);
        }}
      />
    );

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
        onBack={() => go("opening")}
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
          go("opening");
        }}
        onNext={() => {
          // During a stretch, Next goes on to the step's question.
          const question = player.timeline?.cues.find((c) => c.step === at && !c.move);
          if (now.cue.move && question) return player.seek(question.start);
          if (i < 4) return jump(examenSteps[i + 1].id);
          // The guide's own Amen, then the bell. Pressing again skips them.
          if (at !== "night") return jump("night");
          finish(true);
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
    if (p === "lectio") {
      setGroup(null);
      return go("choose");
    }
    go(p);
  };
  if (guest) return <Landing {...guest} onChoose={choosePractice} />;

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
    />
  );
}

const partOfDay = (d: Date) =>
  d.getHours() < 12 ? "this morning" : d.getHours() < 17 ? "this afternoon" : "this evening";
