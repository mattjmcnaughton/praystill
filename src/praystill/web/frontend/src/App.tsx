import { useEffect, useRef, useState } from "react";
import { type Passage, alone, examenSteps, passages } from "./content";
import { ChoosePassage, SetUpLectio, SetUpWord, words } from "./screens/BeforeYouPray";
import { Examen, type ExamenStep, GoodNight } from "./screens/Examen";
import { Opening } from "./screens/Opening";
import { Kept, Lectio, OneWord } from "./screens/Praying";
import { touch } from "./session/sound";
import { type Settings, examen, layOut, lectio, oneWord } from "./session/timeline";
import { usePlayer } from "./session/usePlayer";

type Place = "opening" | "choose" | "lectio" | "kept" | "word" | "examen" | "night";
const PARTS_OF_DAY: Record<string, number> = { walk: 16.5, morning: 8, midday: 12.5, evening: 18 };

export function App({
  startAt = "morning",
  shortSilences = true,
  live = false,
}: {
  startAt?: "morning" | "evening";
  shortSilences?: boolean;
  /** Show the real day and time on the opening screen. */
  live?: boolean;
}) {
  const [time, setTime] = useState(startAt);
  const [place, setPlace] = useState<Place>("opening");
  const [settings, setSettings] = useState<Settings>({ minutes: 10, bell: "Bowl", every: 2 });
  const [passage, setPassage] = useState<Passage>(passages[0]);
  const [recorded, setRecorded] = useState(passages.slice(0, 3).map((p) => p.id));
  const [kept, setKept] = useState<number | null>(null);
  const [today, setToday] = useState<string>();
  const [word, setWord] = useState(words[1]);
  const [hour, setHour] = useState(16.5);
  const [held, setHeld] = useState(false); // you are moving the light, so the guide waits
  const [marks, setMarks] = useState<number[]>([]);
  const [chosen, setChosen] = useState<number | null>(null);

  const player = usePlayer(() =>
    setPlace((p) => (p === "lectio" ? "kept" : p === "examen" ? "night" : "opening")),
  );
  const { now } = player;
  const change = (next: Settings) => {
    if (next.bell !== settings.bell) touch.bell(next.bell);
    setSettings(next);
  };
  const go = (to: Place) => {
    player.stop();
    setPlace(to);
  };

  // The mock pretends to record a passage it has not saved. The real app would do it here.
  const recording = place === "lectio" && !recorded.includes(passage.id);
  useEffect(() => {
    if (!recording) return;
    const t = setTimeout(() => setRecorded((r) => [...r, passage.id]), 3500);
    return () => clearTimeout(t);
  }, [recording, passage.id]);

  // After the third reading, the phrase you kept is heard once more on its own.
  const echoed = useRef(false);
  const inPrayer = now?.cue.step === "Pray" && now.cue.kind === "silence" && place === "lectio";
  const echo = inPrayer && now.into > 1.5;
  useEffect(() => {
    if (!inPrayer) echoed.current = false;
    if (!echo || echoed.current || kept === null) return;
    echoed.current = true;
    const p = passage.phrases[kept];
    touch.phrase(passage.id, p.at, p.dur);
  }, [inPrayer, echo, kept, passage]);

  // In the examen the light goes to each part of the day as the guide names it.
  const part = place === "examen" && now ? PARTS_OF_DAY[now.cue.step] : undefined;
  useEffect(() => {
    if (part === undefined || held) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return setHour(part);
    const t = setInterval(
      () => setHour((h) => (Math.abs(part - h) < 0.05 ? part : h + (part - h) * 0.12)),
      40,
    );
    return () => clearInterval(t);
  }, [part, held]);

  const controls = {
    paused: player.paused,
    onPause: player.pause,
    onEnd: () => go("opening"),
    onRing: () => touch.bell(settings.bell, 0.14),
  };

  if (place === "choose")
    return (
      <ChoosePassage
        recorded={recorded}
        onBack={() => go("opening")}
        onChoose={(p) => {
          setPassage(p);
          setKept(null);
          go("lectio");
        }}
      />
    );

  if (place === "lectio")
    return now ? (
      <Lectio
        passage={passage}
        {...now}
        kept={kept}
        onKeep={(i) => setKept(kept === i ? null : i)}
        {...controls}
      />
    ) : (
      <SetUpLectio
        passage={passage}
        settings={settings}
        recording={recording}
        onChange={change}
        onBack={() => go("choose")}
        onBegin={() => {
          touch.wake();
          setKept(null);
          player.start(layOut(lectio(passage), settings, shortSilences), settings.bell);
        }}
      />
    );

  if (place === "kept")
    return (
      <Kept
        passage={passage}
        kept={kept}
        onDone={() => {
          if (kept !== null) setToday(alone(passage.phrases[kept].text));
          go("opening");
        }}
      />
    );

  if (place === "word")
    return now ? (
      <OneWord word={word} {...now} {...controls} />
    ) : (
      <SetUpWord
        word={word}
        settings={settings}
        onWord={setWord}
        onChange={change}
        onBack={() => go("opening")}
        onBegin={() => {
          touch.wake();
          player.start(layOut(oneWord(), settings, shortSilences), settings.bell);
        }}
      />
    );

  if (place === "examen") {
    const at = now?.cue.step ?? "still";
    const step = (at in PARTS_OF_DAY ? "walk" : at === "night" ? "ahead" : at) as ExamenStep;
    const i = examenSteps.findIndex((s) => s.id === step);
    const jump = (to: string) => {
      const cue = player.timeline?.cues.find((c) => c.step === to);
      if (cue) player.seek(cue.start);
      setHeld(false);
    };
    const hold = () => {
      if (!held) player.pause(true);
      setHeld(true);
    };
    const quarter = Math.round(hour * 4) / 4;
    return (
      <Examen
        step={step}
        hour={quarter}
        marks={marks}
        chosen={chosen}
        onHour={(h) => {
          hold();
          setHour(h);
        }}
        onMark={() => {
          hold();
          setHour(quarter);
          setMarks((m) =>
            m.includes(quarter)
              ? m.filter((x) => x !== quarter)
              : [...m, quarter].sort((a, b) => a - b),
          );
        }}
        onPick={(h) => {
          hold();
          setChosen(h);
        }}
        onBack={() => (i ? jump(examenSteps[i - 1].id) : go("opening"))}
        onNext={() => (i < 4 ? jump(examenSteps[i + 1].id) : go("night"))}
      />
    );
  }

  if (place === "night")
    return (
      <GoodNight
        marks={marks}
        onDone={() => {
          setTime("evening");
          go("opening");
        }}
      />
    );

  return (
    <Opening
      time={time}
      kept={today}
      now={live ? new Date() : undefined}
      onChoose={(p) => {
        if (p === "lectio") return go("choose");
        if (p === "word") return go("word");
        setMarks([]);
        setChosen(null);
        setHeld(false);
        setHour(16.5);
        setPlace("examen");
        player.start(layOut(examen(), settings, shortSilences), settings.bell);
      }}
    />
  );
}
