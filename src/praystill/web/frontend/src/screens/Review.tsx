import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Screen } from "../Wall";
import { alone } from "../content";
import type { Backend, MemoryCard, MemoryItem, ReviewResult } from "../lib/backend";
import {
  type Blank,
  type Exercise,
  again,
  bare,
  cardsOf,
  firstLetters,
  plan,
  textOf,
  worse,
} from "../memory/exercises";
import { touch } from "../session/sound";
import { Bar, BarButton, Button, Top } from "../ui";
import { Panes, when } from "./Memory";

type Done = (result: ReviewResult | null, each?: Record<number, ReviewResult>) => void;
type Saved = MemoryItem | "saving" | "failed";

/**
 * A review: each passage's exercises in turn. A passage's result is sent as
 * soon as its last exercise ends, so stopping early keeps what was done. A
 * passage that slipped comes back once more at the end.
 */
export function Review({
  backend,
  cards,
  seed = Date.now() % 100_000,
  onStop,
  onHome,
  homeLabel = "Home",
}: {
  backend: Backend;
  cards: MemoryCard[];
  seed?: number;
  /** Stop partway: what was finished is already sent. */
  onStop?: () => void;
  onHome?: () => void;
  /** In a routine, the review ends with Go on. */
  homeLabel?: string;
}) {
  const queryClient = useQueryClient();
  const first = useMemo(() => plan(cards, seed), [cards, seed]);
  const [list, setList] = useState(first);
  const [k, setK] = useState(0);
  const results = useRef<Record<number, ReviewResult>>({});
  const [saved, setSaved] = useState<Record<number, Saved>>({});

  const send = (i: number) => {
    const card = cards[i];
    setSaved((s) => ({ ...s, [i]: "saving" }));
    backend
      .review(card.id, results.current[i] ?? "good")
      .then((item) => setSaved((s) => ({ ...s, [i]: item })))
      .catch(() => setSaved((s) => ({ ...s, [i]: "failed" })))
      .finally(() => {
        queryClient.invalidateQueries({ queryKey: ["memory"], exact: true });
        queryClient.invalidateQueries({ queryKey: ["me"], exact: true });
      });
  };

  const done: Done = (result, each = {}) => {
    const e = list[k];
    for (const i of cardsOf(e)) {
      const r = each[i] ?? result;
      if (r && !(e.kind === "gap" && e.retry))
        results.current[i] = worse(results.current[i] ?? "good", r);
    }
    const extra: Exercise[] = [];
    for (const i of cardsOf(e)) {
      const later = first.slice(k + 1).some((x) => cardsOf(x).includes(i));
      if (k < first.length && !later && saved[i] === undefined) {
        send(i);
        if (results.current[i] !== "good") extra.push(again(cards, i, seed));
      }
    }
    if (extra.length) setList((l) => [...l, ...extra]);
    setK(k + 1);
  };

  if (k >= list.length)
    return <Finished cards={cards} saved={saved} onHome={onHome} homeLabel={homeLabel} />;
  const e = list[k];
  const card = "card" in e ? cards[e.card] : null;
  const fresh = card && card.reviews === 0;
  const frame = {
    label: card
      ? `${e.kind === "gap" && e.retry ? "Once more" : fresh ? "New" : "Review"} · ${card.reference}`
      : "Review",
    step: k,
    steps: list.length,
    onStop,
  };
  switch (e.kind) {
    case "hear":
      return <Hear key={k} {...frame} card={cards[e.card]} onNext={() => done(null)} />;
    case "order":
      return <Order key={k} {...frame} e={e} done={done} />;
    case "gap":
      return <Gap key={k} {...frame} e={e} done={done} />;
    case "phrase":
      return <PhraseGap key={k} {...frame} e={e} done={done} />;
    case "match":
      return <Match key={k} {...frame} e={e} cards={cards} done={done} />;
    case "letters":
      return <Letters key={k} {...frame} card={cards[e.card]} done={done} />;
    case "recite":
      return <Recite key={k} {...frame} card={cards[e.card]} done={done} />;
  }
}

type Frame = { label: string; step: number; steps: number; onStop?: () => void };

/** Every exercise on the wall: the light crosses it as the review goes on. */
function ExerciseScreen({
  label,
  step,
  steps,
  onStop,
  ask,
  children,
  controls,
  next,
}: Frame & {
  ask: string;
  children: ReactNode;
  controls?: ReactNode;
  /** Shown in the bar once the exercise is answered. */
  next?: { label?: string; onClick: () => void } | null;
}) {
  const through = steps ? step / steps : 0;
  useKeys({ Enter: () => next?.onClick() });
  return (
    <Screen light={{ through }}>
      <Top left={label} right={`${step + 1} of ${steps}`} />
      <div
        className="track mt-2 wide:mt-4 wide:max-w-[min(640px,calc(100%-460px))]"
        aria-hidden="true"
      >
        <b style={{ width: `${through * 100}%` }} />
        <i style={{ left: `${through * 100}%` }} />
      </div>
      <p className="mt-6 text-[15px] text-dim wide:mt-12 wide:text-[17px]">{ask}</p>
      <div className="min-h-0 overflow-y-auto wide:max-w-[min(720px,calc(100%-460px))]">
        {children}
      </div>
      <div className="space min-h-4 flex-1" />
      <div className="side">
        {controls}
        <Bar>
          <BarButton onClick={onStop}>Stop</BarButton>
          {next && <BarButton onClick={next.onClick}>{next.label ?? "Next"}</BarButton>}
        </Bar>
      </div>
    </Screen>
  );
}

/** Keys for an exercise on a keyboard: 1 to 4 for an answer, Enter for Next. */
function useKeys(map: Record<string, (() => void) | undefined>) {
  const latest = useRef(map);
  latest.current = map;
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, button")) {
        if (e.key === "Enter") return;
      }
      const run = latest.current[e.key];
      if (run) {
        e.preventDefault();
        run();
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);
}

const big = "mt-3 text-[23px] font-light leading-[1.42] wide:text-[38px] wide:leading-[1.28]";

/** Hear it in the guide's voice while its phrases appear, or read it slowly where it is not recorded yet. */
function Hear({ card, onNext, ...frame }: Frame & { card: MemoryCard; onNext: () => void }) {
  const r = card.recording;
  const times = r?.status === "ready" && r.audio_url && r.phrase_times ? r.phrase_times : null;
  const [shown, setShown] = useState(times ? 0 : 1);
  const [playing, setPlaying] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  // Without a recording the phrases appear at a slow reading pace.
  useEffect(() => {
    if (times || shown >= card.phrases.length) return;
    const t = setTimeout(() => setShown(shown + 1), 600 + card.phrases[shown - 1].text.length * 55);
    return () => clearTimeout(t);
  }, [times, shown, card.phrases]);
  const play = () => {
    if (!times || !r?.audio_url) return;
    timers.current.forEach(clearTimeout);
    const start = times[0].at;
    const end = times[times.length - 1].at + times[times.length - 1].dur;
    setShown(0);
    setPlaying(true);
    touch.phrase(r.audio_url, start, end - start).catch(() => setPlaying(false));
    timers.current = [
      ...times.map((t, i) => setTimeout(() => setShown(i + 1), (t.at - start) * 1000)),
      setTimeout(() => setPlaying(false), (end - start) * 1000),
    ];
  };
  return (
    <ExerciseScreen
      {...frame}
      ask={times ? "Listen, and read along." : "Read it slowly, aloud if you can."}
      next={{ onClick: onNext }}
      controls={
        times && (
          <div className="mb-3">
            <Button disabled={playing} onClick={play}>
              {playing ? "Listening…" : shown ? "Hear it again" : "Hear it"}
            </Button>
          </div>
        )
      }
    >
      <div className={`${big} wide:mt-6`}>
        {card.phrases.map((p, i) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: a passage's phrases never move.
            key={i}
            className={`block pl-7 -indent-7 transition-opacity duration-700 motion-reduce:transition-none ${p.indent ? "pl-12" : ""} ${i < shown ? "" : "opacity-0"}`}
          >
            {p.text}
          </span>
        ))}
      </div>
    </ExerciseScreen>
  );
}

/** Tap the pieces in order. A wrong one is struck through quietly and stays. */
function Order({
  e,
  done,
  ...frame
}: Frame & { e: Extract<Exercise, { kind: "order" }>; done: Done }) {
  const [placed, setPlaced] = useState<number[]>([]);
  const [wrong, setWrong] = useState<number | null>(null);
  const [slipped, setSlipped] = useState(false);
  const finished = placed.length === e.pieces.length;
  const tap = (i: number) => {
    if (i === placed.length) {
      setPlaced([...placed, i]);
      setWrong(null);
    } else {
      setWrong(i);
      setSlipped(true);
    }
  };
  return (
    <ExerciseScreen
      {...frame}
      ask="Put the pieces in order."
      next={finished ? { onClick: () => done(slipped ? "nearly" : "good") } : null}
      controls={
        <div className="wide:w-[400px]">
          {e.shuffled
            .filter((i) => !placed.includes(i))
            .map((i) => (
              <button
                key={i}
                type="button"
                onClick={() => tap(i)}
                className={`block min-h-[52px] w-full border-t border-rule py-2 text-left text-[17px] leading-snug underline-offset-[5px] hover:underline ${wrong === i ? "text-dim line-through" : ""}`}
              >
                {e.pieces[i]}
              </button>
            ))}
          {finished && (
            <p className="mb-2 text-[15px]">
              {slipped ? "That is the verse, after a slip." : "That is the verse."}
            </p>
          )}
        </div>
      }
    >
      <div className="mt-4 text-[19px] leading-[1.42] wide:text-[30px]">
        {e.pieces.map((p, i) =>
          i < placed.length ? (
            <span key={p} className="block py-1">
              {p}
            </span>
          ) : (
            // biome-ignore lint/suspicious/noArrayIndexKey: empty places have only their position.
            <span key={`hole${i}`} className="block h-8 border-b border-dashed border-rule" />
          ),
        )}
      </div>
    </ExerciseScreen>
  );
}

/** Options for one blank, chosen by tap or by the keys 1 to 4. */
function Options({
  options,
  right,
  picked,
  onPick,
  long,
}: {
  options: string[];
  right: string;
  picked: string | null;
  onPick: (o: string) => void;
  long?: boolean;
}) {
  useKeys(
    Object.fromEntries(
      options.map((o, i) => [String(i + 1), picked ? undefined : () => onPick(o)]),
    ),
  );
  return (
    <div className={`grid border-t border-rule ${long ? "" : "grid-cols-2 wide:grid-cols-1"}`}>
      {options.map((o, i) => (
        <button
          key={o}
          type="button"
          disabled={!!picked}
          aria-keyshortcuts={String(i + 1)}
          onClick={() => onPick(o)}
          className={`min-h-[60px] border-b border-rule py-2 text-left underline-offset-[6px] enabled:hover:underline ${long ? "text-[17px] leading-snug" : `text-[19px] ${i % 2 ? "pl-4 wide:pl-0" : "border-r pr-3 wide:border-r-0"}`} ${picked && o === right ? "font-semibold underline decoration-[1.5px]" : ""} ${picked === o && o !== right ? "text-dim line-through" : ""}`}
        >
          {o}
        </button>
      ))}
    </div>
  );
}

/** Fill each missing word in turn. */
function Gap({ e, done, ...frame }: Frame & { e: Extract<Exercise, { kind: "gap" }>; done: Done }) {
  const [n, setN] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [slipped, setSlipped] = useState(false);
  const blank: Blank | undefined = e.blanks[n];
  const right = blank ? bare(e.words[blank.at]) : "";
  const last = n === e.blanks.length - 1;
  const filled = (i: number) => {
    const b = e.blanks.findIndex((x) => x.at === i);
    return b < 0 || b < n || (b === n && picked !== null);
  };
  const pick = (o: string) => {
    setPicked(o);
    if (o !== right) setSlipped(true);
  };
  const on = () => {
    if (!last) {
      setN(n + 1);
      setPicked(null);
    } else done(slipped ? "nearly" : "good");
  };
  return (
    <ExerciseScreen
      {...frame}
      ask={
        e.blanks.length > 1
          ? `Complete the verse: ${e.blanks.length} words are missing.`
          : "Complete the verse."
      }
      next={picked ? { onClick: on } : null}
      controls={
        <div className="wide:w-[400px]">
          <Options options={blank.options} right={right} picked={picked} onPick={pick} />
          <p className="min-h-11 pt-2 text-[15px]" aria-live="polite">
            {picked ? (picked === right ? "Yes." : `It reads “${right}.”`) : ""}
          </p>
        </div>
      }
    >
      <p className={big}>
        {e.words.map((w, i) => {
          const isBlank = e.blanks.some((b) => b.at === i);
          const lead = w.match(/^[^\p{L}\p{N}]*/u)?.[0] ?? "";
          const tail = w.slice(lead.length + bare(w).length);
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: words of a verse never move.
            <span key={i}>
              {isBlank ? (
                <>
                  {lead}
                  {filled(i) ? (
                    <span className="font-semibold underline decoration-[1.5px] underline-offset-[6px]">
                      {bare(w)}
                    </span>
                  ) : (
                    <span
                      className={`inline-block min-w-[88px] border-b-[1.5px] ${e.blanks[n]?.at === i ? "border-current" : "border-rule"}`}
                    >
                      &nbsp;
                    </span>
                  )}
                  {tail}
                </>
              ) : (
                w
              )}{" "}
            </span>
          );
        })}
      </p>
    </ExerciseScreen>
  );
}

/** Choose the missing phrase. */
function PhraseGap({
  e,
  done,
  ...frame
}: Frame & { e: Extract<Exercise, { kind: "phrase" }>; done: Done }) {
  const [picked, setPicked] = useState<string | null>(null);
  const right = e.phrases[e.blank];
  return (
    <ExerciseScreen
      {...frame}
      ask="Choose the missing phrase."
      next={picked ? { onClick: () => done(picked === right ? "good" : "nearly") } : null}
      controls={
        <div className="wide:w-[400px]">
          <Options long options={e.options} right={right} picked={picked} onPick={setPicked} />
          <p className="min-h-11 pt-2 text-[15px]" aria-live="polite">
            {picked ? (picked === right ? "Yes." : "Not that one; it is marked above.") : ""}
          </p>
        </div>
      }
    >
      <div className={big}>
        {e.phrases.map((p, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a passage's phrases never move.
          <span key={i} className="block">
            {i === e.blank ? (
              picked ? (
                <span className="font-semibold underline decoration-[1.5px] underline-offset-[6px]">
                  {p}
                </span>
              ) : (
                <span className="inline-block h-[1.1em] w-3/4 border-b-[1.5px] border-current align-bottom" />
              )
            ) : (
              p
            )}
          </span>
        ))}
      </div>
    </ExerciseScreen>
  );
}

/** Tap a reference, then the words it belongs to. */
function Match({
  e,
  cards,
  done,
  ...frame
}: Frame & { e: Extract<Exercise, { kind: "match" }>; cards: MemoryCard[]; done: Done }) {
  const [pick, setPick] = useState<number | null>(null);
  const [pairs, setPairs] = useState<Record<number, true>>({});
  const [miss, setMiss] = useState<number | null>(null);
  const missed = useRef<Record<number, ReviewResult>>({});
  const finished = Object.keys(pairs).length === e.cards.length;
  const word = (j: number) => {
    if (pick === null || pairs[j]) return;
    if (j === pick) {
      setPairs({ ...pairs, [j]: true });
      setPick(null);
      setMiss(null);
    } else {
      setMiss(j);
      missed.current[e.cards[pick]] = "nearly";
    }
  };
  const cell =
    "min-h-[64px] border-t border-rule py-2 text-left text-[16px] leading-snug wide:text-[19px]";
  return (
    <ExerciseScreen
      {...frame}
      ask="Match each reference to its words."
      next={finished ? { onClick: () => done("good", missed.current) } : null}
    >
      <div className="mt-5 grid grid-cols-[minmax(110px,auto)_1fr] gap-x-4 wide:max-w-[640px] wide:grid-cols-[200px_1fr]">
        {e.cards.map((c, row) => {
          const j = e.shuffled[row];
          return (
            <div key={c} className="contents">
              <button
                type="button"
                aria-pressed={pick === row}
                disabled={!!pairs[row]}
                onClick={() => {
                  setPick(row);
                  setMiss(null);
                }}
                className={`${cell} font-medium aria-pressed:underline aria-pressed:decoration-[1.5px] aria-pressed:underline-offset-[5px] disabled:text-dim`}
              >
                {pairs[row] && <b className="mr-2 text-ink">{row + 1}</b>}
                {cards[c].reference}
              </button>
              <button
                type="button"
                disabled={!!pairs[j]}
                onClick={() => word(j)}
                className={`${cell} disabled:text-dim ${miss === j ? "line-through" : ""}`}
              >
                {pairs[j] && <b className="mr-2 text-ink">{j + 1}</b>}
                {e.openings[j]}
              </button>
            </div>
          );
        })}
      </div>
      <p className="mt-3 min-h-6 text-[15px]" aria-live="polite">
        {finished
          ? "All three."
          : miss !== null
            ? "Not that one. Try another."
            : pick === null
              ? ""
              : "Now its words."}
      </p>
    </ExerciseScreen>
  );
}

/** Only first letters. Say it to yourself, and tap a letter only when stuck. */
function Letters({ card, done, ...frame }: Frame & { card: MemoryCard; done: Done }) {
  const words = textOf(card).split(" ");
  const [shown, setShown] = useState<Set<number>>(new Set());
  const [all, setAll] = useState(false);
  return (
    <ExerciseScreen
      {...frame}
      ask="Say it from the first letters. Tap a letter if you need the word."
      next={all ? { onClick: () => done("again") } : null}
      controls={
        <div className="mb-3">
          <p className="min-h-6 pb-2 text-[15px]" aria-live="polite">
            {all
              ? "Shown in full. It comes back tomorrow."
              : shown.size
                ? `${shown.size} word${shown.size > 1 ? "s" : ""} shown.`
                : ""}
          </p>
          {!all && (
            <div className="grid grid-cols-2 gap-[10px]">
              <button
                type="button"
                onClick={() => setAll(true)}
                className="min-h-[52px] rounded-[3px] border border-rule text-[17px] hover:bg-ink/10"
              >
                Show it
              </button>
              <Button onClick={() => done(shown.size ? "nearly" : "good")}>I said it</Button>
            </div>
          )}
        </div>
      }
    >
      <p className="mt-4 text-[25px] font-light leading-[1.6] tracking-[0.02em] wide:text-[36px]">
        {words.map((w, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: words of a verse never move.
          <span key={i}>
            <button
              type="button"
              disabled={all || shown.has(i)}
              onClick={() => setShown(new Set(shown).add(i))}
              aria-label={all || shown.has(i) ? w : `Show word ${i + 1}`}
              className={`px-px ${shown.has(i) ? "font-normal underline decoration-rule underline-offset-[6px]" : ""}`}
            >
              {all || shown.has(i) ? w : firstLetters(w)}
            </button>{" "}
          </span>
        ))}
      </p>
    </ExerciseScreen>
  );
}

/** Say it with no help, then check against the text and say how it went. */
function Recite({ card, done, ...frame }: Frame & { card: MemoryCard; done: Done }) {
  const [open, setOpen] = useState(false);
  const [rated, setRated] = useState<ReviewResult | null>(null);
  const opening = textOf(card).split(" ").slice(0, 4).join(" ");
  const choices: [ReviewResult, string][] = [
    ["good", "Had it"],
    ["nearly", "Nearly"],
    ["again", "Not yet"],
  ];
  return (
    <ExerciseScreen
      {...frame}
      ask={open ? "How did it go?" : "Say it from memory, aloud if you can."}
      next={rated ? { label: "Next", onClick: () => done(rated) } : null}
      controls={
        <div className="mb-3">
          {open ? (
            <div className="grid grid-cols-3 border-t border-rule">
              {choices.map(([r, label]) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={rated === r}
                  onClick={() => setRated(r)}
                  className="min-h-[60px] border-b border-r border-rule text-center text-[18px] last:border-r-0 hover:underline aria-pressed:font-semibold aria-pressed:underline aria-pressed:decoration-[1.5px] aria-pressed:underline-offset-[6px]"
                >
                  {label}
                </button>
              ))}
            </div>
          ) : (
            <Button onClick={() => setOpen(true)}>Show the text</Button>
          )}
        </div>
      }
    >
      {open ? (
        <div className="mt-4 text-[20px] leading-[1.5] wide:text-[30px]">
          {card.phrases.map((p, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a passage's phrases never move.
            <span key={i} className="block">
              {p.text}
            </span>
          ))}
        </div>
      ) : (
        <>
          <p className={`${big} mt-6`}>{card.reference}</p>
          <p className="mt-2 text-[15px] text-dim">It begins “{opening}…”</p>
        </>
      )}
    </ExerciseScreen>
  );
}

/** A passage's opening sentence, up to five phrases: the words left on the wall. */
function firstSentence(card: MemoryCard) {
  const out: string[] = [];
  for (const p of card.phrases.slice(0, 5)) {
    out.push(p.text);
    if (/[.?!][”’]*$/.test(p.text)) break;
  }
  return alone(out.join(" ")).replace(/^[“‘]/, "");
}

/** The end of a review: one phrase left on the wall, and when each passage returns. */
function Finished({
  cards,
  saved,
  onHome,
  homeLabel,
}: {
  cards: MemoryCard[];
  saved: Record<number, Saved>;
  onHome?: () => void;
  homeLabel: string;
}) {
  const [rest, setRest] = useState<number | null>(null);
  const phrase = firstSentence(cards[0]);
  useEffect(() => {
    if (rest === null || rest >= 1) return;
    const t = setTimeout(() => setRest(Math.min(1, rest + 1 / 60)), 1000);
    return () => clearTimeout(t);
  }, [rest]);
  if (rest !== null)
    return (
      <Screen light={{ through: rest }}>
        <Top left="Rest with it" right={rest >= 1 ? "a minute" : ""} />
        <p className="mt-16 max-w-[300px] text-balance text-[27px] font-light leading-[1.28] wide:max-w-[680px] wide:text-[48px]">
          {phrase}
        </p>
        <p className="mt-3 text-[15px] text-dim">{cards[0].reference}</p>
        <div className="space flex-1" />
        <Bar>
          <BarButton onClick={onHome}>{rest >= 1 ? "Amen" : "End"}</BarButton>
        </Bar>
      </Screen>
    );
  return (
    <Screen light={{ through: 1 }}>
      <Top left="Review" right="done" />
      <p className="mt-16 max-w-[300px] text-balance text-[27px] font-light leading-[1.28] wide:max-w-[680px] wide:text-[48px]">
        {phrase}
      </p>
      <p className="mt-3 text-[15px] text-dim">{cards[0].reference}</p>
      <div className="space flex-1" />
      <div aria-live="polite">
        {cards.map((c, i) => {
          const s = saved[i];
          return (
            <div
              key={c.id}
              className="flex min-h-[52px] items-center justify-between border-t border-rule"
            >
              <span className="text-[19px] font-light">{c.reference}</span>
              <span className="flex items-center gap-3 text-[15px] text-dim">
                {s === undefined || s === "saving"
                  ? "saving…"
                  : s === "failed"
                    ? "not confirmed"
                    : when(s)}
                {typeof s === "object" && <Panes lit={s.step} />}
              </span>
            </div>
          );
        })}
      </div>
      <div className="mt-3">
        <Button onClick={() => setRest(0)}>Stay with it a minute</Button>
      </div>
      <Bar>
        <BarButton onClick={onHome}>{homeLabel}</BarButton>
      </Bar>
    </Screen>
  );
}
