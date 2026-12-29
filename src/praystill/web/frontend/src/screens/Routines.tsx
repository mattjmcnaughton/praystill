import { useState } from "react";
import { Screen } from "../Wall";
import type { Routine, RoutineIn, Step } from "../lib/backend";
import { detail, lengthLabel, listed, newStep, parts, practiceNames, total } from "../routines";
import {
  Bar,
  BarButton,
  Button,
  Choice,
  Heading,
  Note,
  Row,
  Said,
  type SaveState,
  Saved,
  Top,
} from "../ui";
import { words } from "./BeforeYouPray";

const Sub = ({ children }: { children: string }) => (
  <p className="mt-3 max-w-[290px] text-[17px] leading-snug wide:mt-5 wide:max-w-[480px] wide:text-[21px]">
    {children}
  </p>
);

/** A step as a line of the routine: its practice, what it will do and how long. */
const StepLine = ({ step }: { step: Step }) => (
  <li className="flex items-start justify-between gap-3 border-t border-rule py-3">
    <span>
      <span className="block text-[22px] font-light tracking-[-0.01em]">
        {practiceNames[step.practice]}
      </span>
      <span className="block text-sm text-dim">{detail(step)}</span>
    </span>
    <span className="shrink-0 pt-1.5 text-[15px] text-dim">{lengthLabel(step)}</span>
  </li>
);

/** On home: the routine for this part of the day, or that it is skipped today. */
export function RoutineOnHome({
  routine,
  today,
  onOpen,
  onSkip,
  onUndo,
  onAll,
  busy,
}: {
  routine?: Routine;
  today: string;
  onOpen?: () => void;
  onSkip?: () => void;
  onUndo?: () => void;
  onAll?: () => void;
  busy?: boolean;
}) {
  const link =
    "min-h-8 shrink-0 text-[15px] underline decoration-1 underline-offset-[5px] disabled:text-dim";
  if (!routine)
    return (
      <p className="mb-3">
        <button type="button" onClick={onAll} className={link}>
          Your routines
        </button>
      </p>
    );
  if (routine.skipped_on === today)
    return (
      <div className="mb-4" aria-live="polite">
        <span className="block text-sm text-dim">Skipped today</span>
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-2xl font-light tracking-[-0.01em]">{routine.name}</span>
          <button type="button" onClick={onUndo} disabled={busy} className={link}>
            Undo
          </button>
        </div>
        <span className="block text-sm text-dim">Home offers it again tomorrow.</span>
      </div>
    );
  const done = routine.done_on === today;
  return (
    <div className="mb-4" aria-live="polite">
      <span className="block text-sm text-dim">{done ? "Prayed today" : "Your routine"}</span>
      <button
        type="button"
        onClick={onOpen}
        className="group flex w-full items-baseline justify-between gap-3 text-left"
      >
        <span className="text-2xl font-light tracking-[-0.01em] decoration-1 underline-offset-[6px] group-hover:underline">
          {routine.name}
        </span>
        <span className="shrink-0 text-[15px] text-dim">{total(routine)} min</span>
      </button>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm text-dim">{listed(routine)}</span>
        {!done && (
          <button type="button" onClick={onSkip} disabled={busy} className={link}>
            Not today
          </button>
        )}
      </div>
    </div>
  );
}

export function RoutineScreen({
  routine,
  hour,
  starting,
  error,
  onBegin,
  onBack,
  onAll,
  onEdit,
}: {
  routine: Routine;
  hour: number;
  starting?: boolean;
  error?: string | null;
  onBegin?: () => void;
  onBack?: () => void;
  onAll?: () => void;
  onEdit?: () => void;
}) {
  return (
    <Screen light={{ hour }}>
      <Top left="Routine" right={routine.steps.length ? `${total(routine)} min` : ""} />
      <Heading>{routine.name}</Heading>
      <Sub>
        {routine.off
          ? "Off. Home doesn’t offer it, but you can begin it here."
          : routine.steps.length
            ? `${listed(routine)}.`
            : "No practices yet."}
      </Sub>
      <div className="space flex-1" />
      <ol aria-label="Practices">
        {routine.steps.map((s, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a practice may appear twice.
          <StepLine key={i} step={s} />
        ))}
      </ol>
      {error && <Note alert>{error}</Note>}
      <div className="mt-3">
        {routine.steps.length ? (
          <Button onClick={onBegin} disabled={starting}>
            {starting ? "Preparing the prayer…" : "Begin"}
          </Button>
        ) : (
          <Button onClick={onEdit}>Add a practice</Button>
        )}
      </div>
      <Bar>
        <BarButton onClick={onBack}>Back</BarButton>
        <BarButton onClick={onAll}>All routines</BarButton>
        <BarButton onClick={onEdit}>Edit</BarButton>
      </Bar>
    </Screen>
  );
}

export function RoutineList({
  routines,
  hour,
  onOpen,
  onNew,
  onBack,
}: {
  routines: Routine[];
  hour: number;
  onOpen?: (id: number) => void;
  onNew?: () => void;
  onBack?: () => void;
}) {
  return (
    <Screen light={{ hour }}>
      <Top left="Routines" />
      <Heading>Your routines</Heading>
      <Sub>
        Home offers the one for the time of day. Turn one off in Edit to stop it being offered.
      </Sub>
      <div className="space min-h-6 flex-1" />
      <div className="-mx-8 min-h-0 overflow-y-auto px-8 [mask-image:linear-gradient(#000_calc(100%-1.5rem),transparent)] wide:mx-0 wide:px-0">
        {routines.map((r) => (
          <button
            key={r.id}
            type="button"
            onClick={() => onOpen?.(r.id)}
            className="group flex w-full items-start justify-between gap-3 border-t border-rule py-3 text-left"
          >
            <span>
              <span className="block text-2xl font-light tracking-[-0.01em] decoration-1 underline-offset-[6px] group-hover:underline">
                {r.name}
              </span>
              <span className="block text-sm text-dim">{listed(r) || "no practices"}</span>
            </span>
            <span className="shrink-0 pt-1.5 text-[15px] text-dim">{r.off ? "off" : r.part}</span>
          </button>
        ))}
        <Row title="New routine" note="" onClick={onNew} />
      </div>
      <Bar>
        <BarButton onClick={onBack}>Back</BarButton>
      </Bar>
    </Screen>
  );
}

const arrow =
  "min-h-11 w-10 shrink-0 text-[18px] text-dim enabled:hover:text-ink disabled:opacity-35";

/**
 * Making or changing a routine. Changes are kept here until Done saves them, so
 * Cancel leaves the routine as it was.
 */
export function EditRoutine({
  routine,
  hour,
  saving,
  error,
  onSave,
  onDelete,
  onCancel,
}: {
  /** The routine to change; one without an id is new. */
  routine: RoutineIn & { id?: number };
  hour: number;
  saving?: boolean;
  error?: string | null;
  onSave?: (r: RoutineIn) => void;
  onDelete?: () => void;
  onCancel?: () => void;
}) {
  const [draft, setDraft] = useState<RoutineIn>(routine);
  const [view, setView] = useState<"edit" | "add" | number>("edit");
  const [sure, setSure] = useState(false);
  const steps = draft.steps;
  const setSteps = (next: Step[]) => setDraft({ ...draft, steps: next });
  const top = routine.id === undefined ? "New routine" : "Edit routine";

  if (view === "add")
    return (
      <Screen light={{ hour }}>
        <Top left={top} />
        <Heading>Add a practice</Heading>
        <Sub>{`It joins the end of ${draft.name.trim() || "this routine"}. You can move it after.`}</Sub>
        <div className="space min-h-6 flex-1" />
        <div>
          {(Object.keys(practiceNames) as Step["practice"][]).map((p) => (
            <Row
              key={p}
              title={practiceNames[p]}
              note=""
              onClick={() => {
                setSteps([...steps, newStep(p)]);
                setView(steps.length);
              }}
            />
          ))}
        </div>
        <Bar>
          <BarButton onClick={() => setView("edit")}>Back</BarButton>
        </Bar>
      </Screen>
    );

  if (typeof view === "number" && steps[view]) {
    const step = steps[view];
    const set = (change: Partial<Step>) =>
      setSteps(steps.map((s, i) => (i === view ? ({ ...s, ...change } as Step) : s)));
    return (
      <Screen light={{ hour }}>
        <Top left={draft.name.trim() || top} right={`${view + 1} of ${steps.length}`} />
        <Heading>{practiceNames[step.practice]}</Heading>
        <Sub>
          {
            {
              lectio: "Four readings of one passage, each with a different way to listen.",
              word: "Rest in God with one word, then only the light.",
              examen: "Look back on the day with God, in five steps.",
              memorize: "Today’s reviews of the passages you are learning by heart.",
              read: "One chapter of the Bible, from where you stopped.",
            }[step.practice]
          }
        </Sub>
        <div className="space flex-1" />
        <div>
          {step.practice === "lectio" && (
            <>
              <Choice
                label="Passage"
                options={[
                  ["next", "next Psalm"],
                  ["choose", "choose each time"],
                ]}
                value={step.passage}
                onChange={(passage) => set({ passage })}
              />
              <Choice
                label="Length"
                options={[
                  [10, "10 min"],
                  [15, "15"],
                  [20, "20"],
                ]}
                value={step.minutes}
                onChange={(minutes) => set({ minutes })}
              />
            </>
          )}
          {step.practice === "word" && (
            <>
              <Choice
                label="Word"
                options={words.map((w) => [w, w])}
                value={step.word}
                onChange={(word) => set({ word })}
              />
              <Choice
                label="Length"
                options={[
                  [5, "5 min"],
                  [10, "10"],
                  [20, "20"],
                  [30, "30"],
                ]}
                value={step.minutes}
                onChange={(minutes) => set({ minutes })}
              />
            </>
          )}
          {step.practice === "examen" && (
            <>
              <Choice
                label="Pace"
                options={[
                  ["guided", "hands-free"],
                  ["own", "at my own pace"],
                ]}
                value={step.pace}
                onChange={(pace) => set({ pace })}
              />
              <Choice
                label="Body"
                options={[
                  ["still", "at rest"],
                  ["stretch", "gentle stretches"],
                ]}
                value={step.stretches ? "stretch" : "still"}
                onChange={(b) => set({ stretches: b === "stretch" })}
              />
              {step.pace === "guided" && (
                <Choice
                  label="Length"
                  options={[
                    [5, "5 min"],
                    [10, "10"],
                    [15, "15"],
                  ]}
                  value={step.minutes}
                  onChange={(minutes) => set({ minutes })}
                />
              )}
            </>
          )}
          {step.practice === "memorize" && (
            <>
              <Choice
                label="Today"
                options={[
                  ["due", "reviews only"],
                  ["new", "and a new one"],
                ]}
                value={step.new ? "new" : "due"}
                onChange={(v) => set({ new: v === "new" })}
              />
              <p className="mb-3 mt-2 text-[15px] leading-snug">
                Up to ten reviews a day. The rest wait for tomorrow.
              </p>
            </>
          )}
          {step.practice === "read" && (
            <p className="mb-3 text-[15px] leading-snug">
              It opens where you stopped reading. Choose Done when you have read.
            </p>
          )}
        </div>
        <Bar>
          <BarButton
            onClick={() => {
              setSteps(steps.filter((_, i) => i !== view));
              setView("edit");
            }}
          >
            Remove
          </BarButton>
          <BarButton onClick={() => setView("edit")}>Done</BarButton>
        </Bar>
      </Screen>
    );
  }

  const move = (i: number, by: number) => {
    const next = [...steps];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    setSteps(next);
  };
  return (
    <Screen light={{ hour }}>
      <Top left={top} right={steps.length ? `${total(draft)} min` : ""} />
      <input
        aria-label="Name"
        value={draft.name}
        maxLength={40}
        placeholder="Name"
        onChange={(e) => setDraft({ ...draft, name: e.target.value })}
        className="mt-7 w-full border-b border-rule bg-transparent pb-1.5 text-[31px] font-light tracking-[-0.012em] placeholder:text-dim focus:border-current focus:outline-none wide:mt-14 wide:max-w-[640px] wide:text-[52px]"
      />
      <div className="space flex-1" />
      <Choice
        label="Home"
        options={[
          ["on", "offers it"],
          ["off", "off"],
        ]}
        value={draft.off ? "off" : "on"}
        onChange={(v) => setDraft({ ...draft, off: v === "off" })}
      />
      <Choice
        label="When"
        options={parts}
        value={draft.part}
        onChange={(part) => setDraft({ ...draft, part })}
      />
      <ol aria-label="Practices">
        {steps.map((s, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a practice may appear twice.
          <li key={i} className="flex items-center border-t border-rule">
            <span className="w-6 shrink-0 text-[15px] text-dim">{i + 1}</span>
            <button
              type="button"
              onClick={() => setView(i)}
              className="min-h-[46px] min-w-0 flex-1 text-left text-[21px] font-light decoration-1 underline-offset-[6px] hover:underline"
            >
              {practiceNames[s.practice]}
            </button>
            <button
              type="button"
              className={arrow}
              disabled={i === 0}
              onClick={() => move(i, -1)}
              aria-label={`Move ${practiceNames[s.practice]} earlier`}
            >
              ↑
            </button>
            <button
              type="button"
              className={arrow}
              disabled={i === steps.length - 1}
              onClick={() => move(i, 1)}
              aria-label={`Move ${practiceNames[s.practice]} later`}
            >
              ↓
            </button>
          </li>
        ))}
      </ol>
      {steps.length < 8 && <Row title="Add a practice" note="" onClick={() => setView("add")} />}
      {error && <Note alert>{error}</Note>}
      {sure && (
        <div className="my-2">
          <Button onClick={onDelete} disabled={saving}>{`Yes, delete ${routine.name}`}</Button>
        </div>
      )}
      <Bar>
        <BarButton onClick={onCancel}>Cancel</BarButton>
        {onDelete && <BarButton onClick={() => setSure(!sure)}>Delete</BarButton>}
        <BarButton
          onClick={() => {
            if (!saving && draft.name.trim()) onSave?.({ ...draft, name: draft.name.trim() });
          }}
        >
          {saving ? "Saving…" : "Done"}
        </BarButton>
      </Bar>
    </Screen>
  );
}

/** Between two practices: what the last one left you, and what comes next. */
export function Between({
  routine,
  at,
  said,
  saved,
  skipped,
  light,
  starting,
  error,
  onGoOn,
  onEnd,
  onSkip,
}: {
  routine: Routine;
  /** The practice just ended. */
  at: number;
  said: string;
  saved?: SaveState;
  skipped?: boolean;
  light: { hour: number } | { through: number };
  starting?: boolean;
  error?: string | null;
  onGoOn?: () => void;
  onEnd?: () => void;
  onSkip?: () => void;
}) {
  const step = routine.steps[at];
  const next = routine.steps[at + 1];
  const later = routine.steps.length > at + 2;
  return (
    <Screen light={light}>
      <Top
        left={practiceNames[step.practice]}
        right={`${routine.name} · ${at + 1} of ${routine.steps.length}`}
      />
      <Said>{skipped ? `You skipped ${practiceNames[step.practice]}.` : said}</Said>
      <div className="space flex-1" />
      {!skipped && <Saved state={saved} />}
      <div className="mb-3 border-t border-rule pb-1 pt-3">
        <span className="block text-sm text-dim">Next</span>
        <span className="block text-2xl font-light tracking-[-0.01em]">
          {practiceNames[next.practice]}
        </span>
        <span className="block text-sm text-dim">
          {lengthLabel(next)} · {detail(next)}
        </span>
      </div>
      {error && <Note alert>{error}</Note>}
      <div className="mt-2">
        <Button onClick={onGoOn} disabled={starting}>
          {starting ? "Preparing…" : "Go on"}
        </Button>
      </div>
      <Bar>
        <BarButton onClick={onEnd}>End here</BarButton>
        <BarButton onClick={onSkip}>
          {later ? `Skip ${practiceNames[next.practice]}` : "Skip it"}
        </BarButton>
      </Bar>
    </Screen>
  );
}

export type StepResult = "prayed" | "ended" | "skipped" | "nothing";

/** The end of a routine: each practice and what came of it. */
export function RoutineDone({
  routine,
  results,
  night,
  kept,
  saved,
  onDone,
}: {
  routine: Routine;
  results: (StepResult | undefined)[];
  night: boolean;
  /** The phrase kept in its lectio, to carry. */
  kept?: string | null;
  saved?: SaveState;
  onDone?: () => void;
}) {
  const word = (s: Step, r: StepResult | undefined) => {
    if (!r) return "not prayed";
    if (r === "skipped") return "skipped";
    if (r === "nothing") return "nothing due";
    if (s.practice === "memorize") return r === "ended" ? "stopped early" : "reviewed";
    if (s.practice === "read") return "read";
    return r === "ended" ? "stopped early" : "prayed";
  };
  return (
    <Screen light={night ? { hour: 21.3 } : { through: 1 }}>
      <Top left={`${routine.name} · done`} />
      <Heading>{night ? "Good night" : "Go in peace"}</Heading>
      {kept && <Sub>{`Carry this with you today: “${kept}”`}</Sub>}
      <div className="space flex-1" />
      <ul aria-label="Practices" className="mb-1.5">
        {routine.steps.map((s, i) => (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: a practice may appear twice.
            key={i}
            className="flex justify-between gap-3 border-t border-rule py-3 text-[17px]"
          >
            <span>{practiceNames[s.practice]}</span>
            <span className="shrink-0 text-[15px] text-dim">{word(s, results[i])}</span>
          </li>
        ))}
      </ul>
      <Saved state={saved} />
      <Button onClick={onDone}>Done</Button>
    </Screen>
  );
}
