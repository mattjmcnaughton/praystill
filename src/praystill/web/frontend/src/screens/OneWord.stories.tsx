import type { Meta, StoryObj } from "@storybook/react-vite";
import { passages } from "../content";
import { layOut, oneWord } from "../session/timeline";
import { OneWord } from "./Praying";

export default { title: "Screens/Contemplative prayer" } satisfies Meta;
type Story = StoryObj;

function Moment({ step, kind, into = 0 }: { step: string; kind: string; into?: number }) {
  const passage = passages[2];
  const plan = oneWord("male", passage, "both");
  const { cues, total } = layOut(plan, { minutes: 20, bell: "Bowl", every: 5 });
  const cue = cues.find((c) => c.step === step && c.kind === kind);
  if (!cue) throw new Error(`No ${kind} in ${step}`);
  return (
    <OneWord
      word="peace"
      passage={passage}
      cue={cue}
      into={into}
      through={(cue.start + into) / total}
    />
  );
}

/** A passage opens the prayer, shown phrase by phrase as it is read. */
export const OpeningPassage: Story = { render: () => <Moment step="Open" kind="read" into={9} /> };
export const Begin: Story = { render: () => <Moment step="Begin" kind="say" /> };
export const WithTheWord: Story = { render: () => <Moment step="Rest" kind="silence" /> };
/** The word fades, and the light tells the time. */
export const Rest: Story = { render: () => <Moment step="Rest" kind="silence" into={600} /> };
export const Return: Story = { render: () => <Moment step="Return" kind="say" /> };
/** The passage closes the prayer, before the Amen. */
export const ClosingPassage: Story = { render: () => <Moment step="Close" kind="silence" /> };
