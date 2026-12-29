import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { fakeBackend } from "../lib/fakeBackend";
import { Books, Highlights, Reader } from "./Read";

const meta = { title: "Screens/Read", component: Reader } satisfies Meta<typeof Reader>;
export default meta;
type Story = StoryObj<typeof meta>;

/** John 15, opened where you stopped: verse 4. */
export const Chapter: Story = {
  args: { backend: fakeBackend(), at: { book: "JHN", chapter: 15 }, mark: 4 },
  render: function Render(args) {
    const [backend] = useState(() => fakeBackend());
    return <Reader {...args} backend={backend} />;
  },
};

export const BooksAndChapters: Story = {
  args: Chapter.args,
  render: function Render(args) {
    const [backend] = useState(() => fakeBackend());
    return <Books backend={backend} at={args.at} />;
  },
};

export const NoHighlightsYet: Story = {
  args: Chapter.args,
  render: function Render() {
    const [backend] = useState(() => fakeBackend());
    return <Highlights backend={backend} />;
  },
};
