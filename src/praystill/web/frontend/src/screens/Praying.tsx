import type { ReactNode } from "react";
import { type Light, Screen } from "../Wall";
import { type Passage as PassageData, alone, movements } from "../content";
import { type Placed, phrasesBegun } from "../session/timeline";
import { Bar, BarButton, Button, Passage, Said, type SaveState, Saved, Top } from "../ui";

type Controls = {
  paused?: boolean;
  onPause?: (on: boolean) => void;
  onEnd?: () => void;
  /** In a routine, where it is: "Night · 2 of 2". */
  context?: string;
};

export const Running = ({ paused, onPause, onEnd }: Controls) => (
  <Bar>
    <BarButton onClick={() => onPause?.(!paused)}>{paused ? "Go on" : "Pause"}</BarButton>
    <BarButton onClick={onEnd}>End</BarButton>
  </Bar>
);

/** The whole wall is the bell. */
const TouchWall = ({ onRing, children }: { onRing?: () => void; children?: ReactNode }) => (
  <button
    type="button"
    onClick={onRing}
    aria-label="Ring the bell"
    className="space mx-[calc(var(--pad)*-1)] flex flex-1 items-start px-[--pad] pt-16 text-left"
  >
    {children}
  </button>
);

/**
 * Lectio divina. The words leave the wall as the prayer deepens: the whole passage,
 * then the phrase you kept, then only the light.
 */
export function Lectio({
  passage,
  cue,
  into = 0,
  through,
  kept,
  onKeep,
  onRing,
  ...controls
}: {
  passage: PassageData;
  cue: Placed;
  into?: number;
  through: number;
  kept: number | null;
  onKeep?: (i: number) => void;
  onRing?: () => void;
} & Controls) {
  const { step, kind } = cue;
  const phrase = kept === null ? null : alone(passage.phrases[kept].text);
  const light: Light = { through };
  let wall: ReactNode = null;
  let help = "";
  const begun = cue.kind === "read" ? phrasesBegun(cue, into) : undefined;

  if (step === "Close") wall = kind === "say" && <Said>Amen.</Said>;
  else if (kind === "bell") wall = <Said>Be still.</Said>;
  else if (cue.kind === "say") wall = <Said>{cue.line.text}</Said>;
  else if (step === "Read") {
    wall = <Passage phrases={passage.phrases} shown={begun} begun={begun} />;
  } else if (step === "Meditate") {
    wall = <Passage phrases={passage.phrases} begun={begun} kept={kept} onKeep={onKeep} />;
    help = phrase ? "Stay with it." : "Touch the phrase that stays with you.";
  } else if (step === "Pray") {
    wall = phrase && <Said>{phrase}</Said>;
    help = kind === "silence" ? "Answer God in your own words, or none." : "";
  } else if (kind === "silence") help = "Touch the wall to ring the bell.";

  const resting = step === "Contemplate" && kind === "silence";
  return (
    <Screen light={light}>
      <Top left={passage.ref} right={controls.context} />
      {resting ? (
        <TouchWall onRing={onRing} />
      ) : (
        <>
          {wall}
          <div className="space flex-1" />
        </>
      )}
      <p className="mb-3 min-h-6 text-[16px]" aria-live="polite">
        {help}
      </p>
      <ol className="mb-2 flex justify-between text-[15px] text-dim">
        {movements.map((m) => (
          <li
            key={m}
            aria-current={m === step ? "step" : undefined}
            className="underline-offset-[6px] aria-[current]:font-semibold aria-[current]:text-ink aria-[current]:underline"
          >
            {m}
          </li>
        ))}
      </ol>
      <Running {...controls} />
    </Screen>
  );
}

export function Kept({
  passage,
  kept,
  saved,
  onDone,
}: { passage: PassageData; kept: number | null; saved?: SaveState; onDone?: () => void }) {
  return (
    <Screen light={{ through: 1 }}>
      <Top left={passage.ref} />
      {kept === null ? (
        <Said>You kept this passage in silence.</Said>
      ) : (
        <Said>{alone(passage.phrases[kept].text)}</Said>
      )}
      <div className="space flex-1" />
      {kept !== null && <p className="mb-4 text-[16px]">Carry this with you today.</p>}
      <Saved state={saved} />
      <Button onClick={onDone}>Done</Button>
    </Screen>
  );
}

/**
 * Contemplative prayer: the word is there to begin with, then only the light. A passage read
 * to open or close the prayer appears phrase by phrase, and stays while it settles.
 */
export function OneWord({
  word,
  passage,
  cue,
  into = 0,
  through,
  onRing,
  ...controls
}: {
  word: string;
  passage?: PassageData | null;
  cue: Placed;
  into?: number;
  through: number;
  onRing?: () => void;
} & Controls) {
  const resting = cue.step === "Rest";
  const showWord = resting && into < 6;
  const reading = passage && (cue.step === "Open" || cue.step === "Close") ? passage : null;
  const begun = cue.kind === "read" ? phrasesBegun(cue, into) : undefined;
  return (
    <Screen light={{ through }}>
      <Top left={reading ? reading.ref : "Contemplative prayer"} right={controls.context} />
      {reading ? (
        <>
          <Passage phrases={reading.phrases} shown={begun} begun={begun} />
          <div className="space flex-1" />
        </>
      ) : resting ? (
        <TouchWall onRing={onRing}>
          <span
            className={`text-[52px] font-light leading-none tracking-[-0.02em] wide:text-[96px] transition-opacity duration-[3000ms] motion-reduce:transition-none ${showWord ? "" : "opacity-0"}`}
          >
            {word}
          </span>
        </TouchWall>
      ) : (
        <>
          <Said>
            {cue.kind === "say" ? cue.line.text : cue.step === "Begin" ? "Be still." : ""}
          </Said>
          <div className="space flex-1" />
        </>
      )}
      <p className="mb-3 min-h-6 text-[16px]" aria-live="polite">
        {resting ? "Touch the wall to ring the bell." : ""}
      </p>
      <Running {...controls} />
    </Screen>
  );
}
