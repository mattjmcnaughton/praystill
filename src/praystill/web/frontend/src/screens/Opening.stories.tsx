import type { Meta, StoryObj } from "@storybook/react-vite";
import { Opening } from "./Opening";

const meta = { title: "Screens/Opening", component: Opening } satisfies Meta<typeof Opening>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Morning: Story = { args: { time: "morning" } };
export const AfterLectio: Story = {
  args: { time: "morning", kept: "and in His word I put my hope." },
};
export const Evening: Story = {
  args: { time: "evening", kept: "and in His word I put my hope." },
};
