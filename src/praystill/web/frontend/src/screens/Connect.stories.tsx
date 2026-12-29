import type { Meta, StoryObj } from "@storybook/react-vite";
import type { Backend, OAuthRequest } from "../lib/backend";
import { fakeBackend } from "../lib/fakeBackend";
import { AgentsScreen } from "./Agents";
import { Connect, ConnectRefused } from "./Connect";

export default { title: "Screens/Connect" } satisfies Meta;
type Story = StoryObj;

const asking = (change: Partial<OAuthRequest>): Backend => {
  const fake = fakeBackend();
  return { ...fake, oauthRequest: async (id) => ({ ...(await fake.oauthRequest(id)), ...change }) };
};
const show = (backend: Backend) => () => <Connect backend={backend} id="1" onLeave={() => {}} />;

export const Asking: Story = { render: show(fakeBackend()) };
export const ReadOnlyOnAComputer: Story = {
  render: show(
    asking({
      client_name: "Claude Code",
      client_host: "code.example.test",
      redirect_host: "localhost:53682",
      loopback: true,
      mode: "read_only",
    }),
  ),
};
export const Expired: Story = {
  render: show({
    ...fakeBackend(),
    oauthRequest: async () => {
      throw new Error("This request has expired. Start again in the app.");
    },
  }),
};
export const Refused: Story = { render: () => <ConnectRefused code="redirect_not_listed" /> };
export const Connected: Story = {
  render: () => (
    <AgentsScreen
      backend={{
        ...fakeBackend(),
        apiKeys: async () => [
          {
            id: 1,
            name: "Claude",
            hint: "x7Qa",
            client_host: "claude.example.test",
            created_at: "2026-01-02T08:00:00Z",
            last_used_at: null,
          },
          {
            id: 2,
            name: "Evening script",
            hint: "p3Zk",
            client_host: null,
            created_at: "2026-01-02T08:00:00Z",
            last_used_at: null,
          },
        ],
      }}
    />
  ),
};
