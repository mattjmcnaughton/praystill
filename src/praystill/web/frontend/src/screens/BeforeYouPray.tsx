import { Screen } from "../Wall";
import { type Passage, passages } from "../content";
import {
  type BellName,
  type Cue,
  type Settings,
  layOut,
  lectio,
  oneWord,
  silenceIn,
} from "../session/timeline";
import { Bar, BarButton, Button, Choice, Heading, Row, Top } from "../ui";

export function ChoosePassage({
  recorded = passages.slice(0, 3).map((p) => p.id),
  onChoose,
  onBack,
}: { recorded?: string[]; onChoose?: (p: Passage) => void; onBack?: () => void }) {
  return (
    <Screen light={{ hour: 7.4 }}>
      <Top left="Lectio divina" />
      <Heading>Choose a passage</Heading>
      <div className="flex-1" />
      {passages.map((p) => (
        <Row
          key={p.id}
          title={p.ref}
          note={recorded.includes(p.id) ? "saved" : "new"}
          onClick={() => onChoose?.(p)}
        />
      ))}
      <Bar>
        <BarButton onClick={onBack}>Back</BarButton>
      </Bar>
    </Screen>
  );
}

const bells: [BellName, string][] = [
  ["Bowl", "bowl"],
  ["Chapel", "chapel"],
  ["Handbell", "handbell"],
];

function Settle({
  cues,
  settings,
  lengths,
  onChange,
}: {
  cues: Cue[];
  settings: Settings;
  lengths: number[];
  onChange?: (s: Settings) => void;
}) {
  const plan = layOut(cues, settings);
  const minutes = Math.round(silenceIn(plan) / 60);
  const rung = plan.sounds.filter((s) => "bell" in s).length;
  const set = (change: Partial<Settings>) => onChange?.({ ...settings, ...change });
  return (
    <>
      <p className="mb-2 text-[15px]">
        About {minutes} minutes of silence, {rung} bells.
      </p>
      <Choice
        label="Minutes"
        options={lengths.map((n) => [n, String(n)])}
        value={settings.minutes}
        onChange={(minutes) => set({ minutes })}
      />
      <Choice
        label="Bell"
        options={bells}
        value={settings.bell}
        onChange={(bell) => set({ bell })}
      />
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
    </>
  );
}

export function SetUpLectio({
  passage,
  settings,
  recording = false,
  onChange,
  onBegin,
  onBack,
}: {
  passage: Passage;
  settings: Settings;
  /** The passage has never been heard before, so its one recording is being made. */
  recording?: boolean;
  onChange?: (s: Settings) => void;
  onBegin?: () => void;
  onBack?: () => void;
}) {
  return (
    <Screen light={{ hour: 7.6 }}>
      <Top left="Lectio divina" />
      <Heading>{passage.ref}</Heading>
      <p className="mt-3 max-w-[270px] text-[17px] leading-snug">
        Four readings, each with a different way to listen.
      </p>
      <div className="flex-1" />
      <Settle
        cues={lectio(passage)}
        settings={settings}
        lengths={[10, 15, 20]}
        onChange={onChange}
      />
      <div className="mt-3">
        <Button onClick={onBegin} disabled={recording}>
          {recording ? "Recording this passage once" : "Begin"}
        </Button>
      </div>
      <Bar>
        <BarButton onClick={onBack}>Back</BarButton>
      </Bar>
    </Screen>
  );
}

export const words = ["Jesus", "peace", "mercy", "yes"];

export function SetUpWord({
  word,
  settings,
  onWord,
  onChange,
  onBegin,
  onBack,
}: {
  word: string;
  settings: Settings;
  onWord?: (w: string) => void;
  onChange?: (s: Settings) => void;
  onBegin?: () => void;
  onBack?: () => void;
}) {
  return (
    <Screen light={{ hour: 9 }}>
      <Top left="Contemplative prayer" />
      <p className="mt-16 text-[52px] font-light leading-none tracking-[-0.02em]">{word}</p>
      <div className="flex-1" />
      <Settle cues={oneWord()} settings={settings} lengths={[10, 20, 30]} onChange={onChange} />
      <Choice label="Word" options={words.map((w) => [w, w])} value={word} onChange={onWord} />
      <div className="mt-3">
        <Button onClick={onBegin}>Begin</Button>
      </div>
      <Bar>
        <BarButton onClick={onBack}>Back</BarButton>
      </Bar>
    </Screen>
  );
}
