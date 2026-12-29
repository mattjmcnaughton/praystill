import { Screen } from "../Wall";
import { type ExamenStep, clock, examenSteps, guide } from "../content";
import type { Pace } from "../session/timeline";
import { Bar, BarButton, Button, Heading, type SaveState, Saved, Top } from "../ui";
import { Running } from "./Praying";

const [FIRST, LAST] = [6.5, 19.5];
const list = (items: string[]) => new Intl.ListFormat("en-US").format(items);

export function Examen({
  step,
  pace = "own",
  part,
  moving,
  paused,
  hour = 16.5,
  marks = [],
  chosen = null,
  onHour,
  onMark,
  onPick,
  onBack,
  onNext,
  onPause,
  onEnd,
}: {
  step: ExamenStep;
  pace?: Pace;
  /** In a guided walk through the day, the part of it the guide has reached. */
  part?: "morning" | "midday" | "evening";
  /** The step is opening with its stretch, before its question is read. */
  moving?: boolean;
  paused?: boolean;
  /** The hour the light is showing. */
  hour?: number;
  marks?: number[];
  chosen?: number | null;
  onHour?: (h: number) => void;
  onMark?: () => void;
  onPick?: (h: number) => void;
  onBack?: () => void;
  onNext?: () => void;
  onPause?: (on: boolean) => void;
  onEnd?: () => void;
}) {
  const own = pace === "own";
  const spoken = moving ? guide[`move-${step}`] : part && guide[part];
  const i = examenSteps.findIndex((s) => s.id === step);
  const light = { still: 18.7, thanks: 18.7, walk: hour, talk: chosen ?? hour, ahead: 7 }[step];
  return (
    <Screen light={{ hour: light }}>
      <Top left="Examen" right={`${i + 1} of 5`} />
      <Heading>{examenSteps[i].title}</Heading>
      {!moving && (
        <p className="mt-3 max-w-[280px] text-[19px] leading-[1.4] wide:mt-5 wide:max-w-[520px] wide:text-[23px]">
          {guide[`examen-${step}`].text}
        </p>
      )}
      {spoken && (
        <p
          className="mt-8 text-balance text-[27px] font-light leading-[1.28] wide:mt-12 wide:max-w-[760px] wide:text-[40px]"
          aria-live="polite"
        >
          {spoken.text}
        </p>
      )}
      <div className="space flex-1" />
      {own && !moving && step === "walk" && (
        <div className="full mb-3">
          <div className="flex justify-between text-[17px]">
            <span>Move the light back</span>
            <output>{clock(hour)}</output>
          </div>
          <div className="relative">
            {marks.map((m) => (
              <span
                key={m}
                className="absolute top-[22px] h-3 w-0.5 bg-current"
                style={{ left: `calc(${(m - FIRST) / (LAST - FIRST)} * (100% - 4px) + 1px)` }}
              />
            ))}
            <input
              type="range"
              className="hours"
              min={FIRST}
              max={LAST}
              step={0.25}
              value={hour}
              aria-label="Hour of the day"
              aria-valuetext={clock(hour)}
              onChange={(e) => onHour?.(+e.target.value)}
            />
          </div>
          <div className="wide:ml-auto wide:mt-4 wide:w-[400px]">
            <Button onClick={onMark}>
              {marks.includes(hour) ? "Remove this mark" : "Mark this moment"}
            </Button>
          </div>
        </div>
      )}
      {own && !moving && step === "talk" && marks.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-x-6">
          {marks.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={m === chosen}
              onClick={() => onPick?.(m)}
              className="min-h-11 text-[17px] underline decoration-1 underline-offset-[6px] aria-pressed:font-semibold"
            >
              {clock(m)}
            </button>
          ))}
        </div>
      )}
      {own ? (
        <Bar>
          <BarButton onClick={onBack}>Back</BarButton>
          <BarButton onClick={onNext}>{i < 4 ? "Next" : "Amen"}</BarButton>
        </Bar>
      ) : (
        <Running paused={paused} onPause={onPause} onEnd={onEnd} />
      )}
    </Screen>
  );
}

export function GoodNight({
  marks = [],
  saved,
  now,
  onDone,
}: {
  marks?: number[];
  saved?: SaveState;
  /** The real date. Stories leave it out and show a fixed one. */
  now?: Date;
  onDone?: () => void;
}) {
  return (
    <Screen light={{ hour: 21.3 }}>
      <Top left={`${now?.toLocaleDateString("en-US", { weekday: "long" }) ?? "Monday"} night`} />
      <Heading>Good night</Heading>
      <p className="mt-3 max-w-[280px] text-[19px] leading-[1.4] wide:mt-5 wide:max-w-[520px] wide:text-[23px]">
        {marks.length ? `You marked ${list(marks.map(clock))}.` : "You kept the day in silence."}
      </p>
      <div className="space flex-1" />
      <Saved state={saved} />
      <Button onClick={onDone}>Done</Button>
    </Screen>
  );
}
