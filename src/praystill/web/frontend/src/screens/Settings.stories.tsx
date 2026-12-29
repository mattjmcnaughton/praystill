import type { Meta, StoryObj } from "@storybook/react-vite";
import type { Me } from "../lib/backend";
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
};

export const WithoutAKey: Story = {
  render: () => <SettingsScreen backend={fakeBackend()} me={me} />,
};
export const WithAKey: Story = {
  render: () => <SettingsScreen backend={fakeBackend()} me={{ ...me, model_key_hint: "4c2e" }} />,
};
export const NoPrayersYet: Story = { render: () => <History backend={fakeBackend()} /> };
export const SignedOut: Story = { render: () => <SignIn /> };
export const NotOnTheList: Story = { render: () => <SignIn refused /> };
