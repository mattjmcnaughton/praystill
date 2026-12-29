import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { fakeBackend } from "../lib/fakeBackend";
import { MemoryHome } from "./Memory";

function Home({ memorizing }: { memorizing: boolean }) {
  const [backend] = useState(() => fakeBackend({ memorizing }));
  return <MemoryHome backend={backend} />;
}

const meta = { title: "Screens/Memorize", component: Home } satisfies Meta<typeof Home>;
export default meta;
type Story = StoryObj<typeof meta>;

export const DueToday: Story = { args: { memorizing: true } };
export const NothingYet: Story = { args: { memorizing: false } };
