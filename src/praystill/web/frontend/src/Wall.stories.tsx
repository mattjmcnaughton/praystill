import type { Meta, StoryObj } from "@storybook/react-vite";
import { Screen } from "./Wall";

const meta = {
  title: "Foundations/Light",
  render: ({ hour }) => <Screen light={{ hour }} />,
  argTypes: { hour: { control: { type: "range", min: 5, max: 22, step: 0.25 } } },
} satisfies Meta<{ hour: number }>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Drag the hour to move the light through a day. */
export const ThroughTheDay: Story = { args: { hour: 9 } };
export const Noon: Story = { args: { hour: 13 } };
export const LateSun: Story = { args: { hour: 18.5 } };
export const Night: Story = { args: { hour: 21.5 } };
