import type { Meta, StoryObj } from "@storybook/react-vite";
import { Examen, GoodNight } from "./Examen";

const meta = {
  title: "Screens/Examen",
  component: Examen,
  argTypes: { hour: { control: { type: "range", min: 6.5, max: 19.5, step: 0.25 } } },
} satisfies Meta<typeof Examen>;
export default meta;
type Story = StoryObj<typeof meta>;

const marks = [8.25, 13.5];

export const BeStill: Story = { args: { step: "still" } };
export const GiveThanks: Story = { args: { step: "thanks" } };
/** Drag the hour in Controls to see the light move. */
export const WalkBack: Story = { args: { step: "walk", hour: 16.5, marks } };
export const TalkToGod: Story = { args: { step: "talk", marks, chosen: 13.5 } };
export const LookAhead: Story = { args: { step: "ahead" } };
/** Hands-free: the light and the words move by themselves. */
export const GuidedWalk: Story = {
  args: { step: "walk", pace: "guided", part: "midday", hour: 12.5 },
};
export const GuidedPaused: Story = { args: { step: "thanks", pace: "guided", paused: true } };
/** With gentle stretches on, each step opens with one before its question is read. */
export const Stretch: Story = { args: { step: "still", pace: "guided", moving: true } };
export const StretchAtOwnPace: Story = { args: { step: "walk", moving: true } };
export const Night: Story = { args: { step: "ahead" }, render: () => <GoodNight marks={marks} /> };
