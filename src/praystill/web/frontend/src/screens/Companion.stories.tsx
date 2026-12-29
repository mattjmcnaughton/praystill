import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import type { Conversation, Me } from "../lib/backend";
import { fakeBackend } from "../lib/fakeBackend";
import { AgentsScreen } from "./Agents";
import { Companion } from "./Companion";

export default { title: "Screens/Companion" } satisfies Meta;
type Story = StoryObj;

const me: Me = {
  email: "friend@example.test",
  voice: "female",
  model_key_hint: "4c2e",
  keys_enabled: true,
  kept: null,
  last_passage: null,
  reading: null,
  memory_due: 0,
};

const earlier: Conversation = {
  id: "8a1f4c62-3b0e-4d7a-9c55-2e6b1d0f7a31",
  title: "A passage for a week of worry",
  last_turn_at: "2026-12-20T21:04:00Z",
  turns: [
    {
      id: "0b8e7a10-5c1d-4f2a-8e6b-9d3c2a1f0e01",
      author: "person",
      text: "Find a passage for a week of worry",
      status: "done",
      tool_calls: [],
      started_at: "2026-12-20T21:03:00Z",
    },
    {
      id: "0b8e7a10-5c1d-4f2a-8e6b-9d3c2a1f0e02",
      author: "agent",
      text: "Philippians 4:4–7 meets worry directly: **“Do not be anxious about anything”**, and then the peace that guards your heart.\n\nThree ways to pray it:\n- Read it slowly, twice\n- Keep the phrase that stops you\n- Rest in that phrase without words\n\nShall I choose it for your lectio?",
      status: "done",
      tool_calls: [
        { tool: "search_scripture", status: "done" },
        { tool: "read_passage", status: "done" },
      ],
      started_at: "2026-12-20T21:03:01Z",
    },
    {
      id: "0b8e7a10-5c1d-4f2a-8e6b-9d3c2a1f0e03",
      author: "person",
      text: "Yes, and record it",
      status: "done",
      tool_calls: [],
      started_at: "2026-12-20T21:04:00Z",
    },
    {
      id: "0b8e7a10-5c1d-4f2a-8e6b-9d3c2a1f0e04",
      author: "agent",
      text: "Done. Philippians 4:4–7 is chosen and recorded in the woman's voice.",
      status: "done",
      tool_calls: [
        {
          tool: "choose_passage",
          status: "done",
          passage: { id: 41, reference: "Philippians 4:4–7" },
        },
        {
          tool: "record_passage",
          status: "done",
          passage: { id: 41, reference: "Philippians 4:4–7" },
        },
      ],
      started_at: "2026-12-20T21:04:01Z",
    },
  ],
};

function Live({ withEarlier, noKey }: { withEarlier?: boolean; noKey?: boolean }) {
  const [backend] = useState(() =>
    fakeBackend({ conversations: withEarlier ? [earlier] : [], keyHint: noKey ? null : "4c2e" }),
  );
  const [agents, setAgents] = useState(false);
  return agents ? (
    <AgentsScreen backend={backend} onBack={() => setAgents(false)} />
  ) : (
    <Companion
      backend={backend}
      me={{ ...me, model_key_hint: noKey ? null : "4c2e" }}
      onPray={() => {}}
      onAgents={() => setAgents(true)}
    />
  );
}

/** Nothing said yet. A starter sends at once; the reply streams in. */
export const Begin: Story = { render: () => <Live /> };
/** With an earlier conversation to open. */
export const WithEarlier: Story = { render: () => <Live withEarlier /> };
/** Someone who has not added an OpenRouter key. */
export const WithoutAKey: Story = { render: () => <Live noKey /> };
export const Agents: Story = { render: () => <AgentsScreen backend={fakeBackend()} /> };
