import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { type Passage, passages } from "../content";
import { layOut, lectio } from "../session/timeline";
import { Kept, Lectio } from "./Praying";

export default { title: "Screens/Lectio divina" } satisfies Meta;
type Story = StoryObj;

/** One moment of a real ten-minute prayer, held still. */
function Moment({
  step,
  kind,
  part = 1,
  keep = null,
  passage = passages[0],
}: { step: string; kind: string; part?: number; keep?: number | null; passage?: Passage }) {
  const [kept, setKept] = useState(keep);
  const { cues, total } = layOut(lectio(passage), { minutes: 10, bell: "Bowl", every: 2 });
  const cue = cues.find((c) => c.step === step && c.kind === kind);
  if (!cue) throw new Error(`No ${kind} in ${step}`);
  const into = cue.dur * part;
  return (
    <Lectio
      passage={passage}
      cue={cue}
      into={into}
      through={(cue.start + into) / total}
      kept={kept}
      onKeep={setKept}
    />
  );
}

export const Guide: Story = { render: () => <Moment step="Read" kind="say" part={0} /> };
/** The words arrive as they are spoken. */
export const Read: Story = { render: () => <Moment step="Read" kind="read" part={0.55} /> };
export const Meditate: Story = { render: () => <Moment step="Meditate" kind="silence" part={0} /> };
export const MeditateKept: Story = {
  render: () => <Moment step="Meditate" kind="silence" part={0.4} keep={1} />,
};
/** Only the phrase you kept is left. You hear it once more in the silence. */
export const Pray: Story = { render: () => <Moment step="Pray" kind="silence" keep={1} /> };
/** The words are gone. Touch the wall for a bell. */
export const Contemplate: Story = {
  render: () => <Moment step="Contemplate" kind="silence" part={0.6} keep={1} />,
};
export const KeptPhrase: Story = { render: () => <Kept passage={passages[0]} kept={1} /> };
export const LongPassage: Story = {
  render: () => <Moment step="Meditate" kind="silence" part={0} passage={passages[2]} />,
};
