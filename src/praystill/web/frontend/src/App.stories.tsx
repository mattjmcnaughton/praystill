import type { Meta, StoryObj } from "@storybook/react-vite";
import { App } from "./App";

/** The app from opening to good night, with sound. Silences last seconds unless you turn that off. */
const meta = {
  title: "Whole app",
  component: App,
  render: (args) => <App key={JSON.stringify(args)} {...args} />,
} satisfies Meta<typeof App>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Morning: Story = { args: { startAt: "morning", shortSilences: true } };
export const Evening: Story = { args: { startAt: "evening", shortSilences: true } };
