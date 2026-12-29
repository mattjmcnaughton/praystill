import type { Meta, StoryObj } from "@storybook/react-vite";
import type { Me, Prayer } from "../lib/backend";
import { fakeBackend } from "../lib/fakeBackend";
import { SignIn } from "./SignIn";
import { History, SettingsScreen } from "./Settings";

export default { title: "Screens/Settings" } satisfies Meta;
type Story = StoryObj;

const me: Me = {
  email: "friend@example.test",
  voice: "female",
  model_key_hint: null,
  keys_enabled: true,
  kept: null,
  last_passage: null,
  reading: null,
  memory_due: 0,
};

export const WithoutAKey: Story = {
  render: () => <SettingsScreen backend={fakeBackend()} me={me} />,
};
export const WithAKey: Story = {
  render: () => <SettingsScreen backend={fakeBackend()} me={{ ...me, model_key_hint: "4c2e" }} />,
};
export const NoPrayersYet: Story = { render: () => <History backend={fakeBackend()} /> };

const prayed = (p: Partial<Prayer> & Pick<Prayer, "id" | "ended_at">): Prayer => ({
  practice: "examen",
  reference: null,
  word: null,
  kept_phrase: null,
  minutes: 12,
  started_at: p.ended_at,
  completed: true,
  ...p,
});
// Monday's light is an examen that ended at 1:12 am Tuesday, which counts for Monday.
const week = [
  prayed({ id: 4, ended_at: "2026-12-29T06:12:00Z" }),
  prayed({
    id: 3,
    practice: "lectio",
    reference: "Psalm 46:10",
    kept_phrase: "Be still, and know that I am God.",
    minutes: 15,
    ended_at: "2026-12-27T12:05:00Z",
  }),
  prayed({ id: 2, practice: "word", word: "Peace", minutes: 20, ended_at: "2026-12-25T11:40:00Z" }),
  prayed({ id: 1, practice: "word", word: "Jesus", minutes: 20, ended_at: "2026-12-24T11:30:00Z" }),
];
const days = ["2026-12-24", "2026-12-25", "2026-12-27", "2026-12-28"];

export const DaysInARow: Story = {
  render: () => (
    <History
      backend={fakeBackend({
        prayers: week,
        streak: { today: "2026-12-29", days, in_a_row: 2, longest: 12 },
      })}
    />
  ),
};
export const JustStarted: Story = {
  render: () => (
    <History
      backend={fakeBackend({
        prayers: week.slice(0, 2),
        streak: {
          today: "2026-12-29",
          days: ["2026-12-27", "2026-12-28"],
          in_a_row: 2,
          longest: 2,
        },
      })}
    />
  ),
};
export const SignedOut: Story = { render: () => <SignIn /> };
export const NotOnTheList: Story = { render: () => <SignIn refused /> };
