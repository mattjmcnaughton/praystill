import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { App } from "./App";
import { fakeBackend } from "./lib/fakeBackend";

/**
 * The app from opening to good night, with sound, against an in-memory server.
 * Silences last seconds unless you turn that off. Psalm 130 is recorded already;
 * choosing another records it.
 */
function WholeApp(props: {
  startAt: "morning" | "evening";
  shortSilences: boolean;
  noKey?: boolean;
  /** Four passages being memorized, three due today. */
  memorizing?: boolean;
}) {
  const [backend] = useState(() =>
    fakeBackend({ keyHint: props.noKey ? null : "4c2e", memorizing: props.memorizing }),
  );
  return <App backend={backend} {...props} />;
}

const meta = {
  title: "Whole app",
  component: WholeApp,
  render: (args) => <WholeApp key={JSON.stringify(args)} {...args} />,
} satisfies Meta<typeof WholeApp>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Morning: Story = { args: { startAt: "morning", shortSilences: true } };
export const Evening: Story = { args: { startAt: "evening", shortSilences: true } };
/** Someone who has not added an OpenRouter key yet. */
export const WithoutAKey: Story = {
  args: { startAt: "morning", shortSilences: true, noKey: true },
};
/** Someone memorizing four passages, three of them due today. Read opens John 15. */
export const Memorizing: Story = {
  args: { startAt: "morning", shortSilences: true, memorizing: true },
};
