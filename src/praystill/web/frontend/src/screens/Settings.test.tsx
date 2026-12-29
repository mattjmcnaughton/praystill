/** Reminder times in Settings: what is sent to the server, and what is shown. */
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { recordRequests } from "../../tests/requests";
import { type Me, server } from "../lib/backend";
import { SettingsScreen } from "./Settings";

afterEach(() => vi.unstubAllGlobals());

function Wired() {
  const me = useQuery({ queryKey: ["me"], queryFn: server.me });
  return <SettingsScreen backend={server} me={me.data} phone="needs_home_screen" />;
}

it("adds and removes times with the phone's zone, showing what the server kept", async () => {
  const me: Me = {
    email: "friend@example.test",
    voice: "female",
    model_key_hint: null,
    keys_enabled: true,
    kept: null,
    last_passage: null,
    reading: null,
    memory_due: 0,
    reminder_times: ["07:00:00"],
    push_key: "BServerKey",
  };
  const requests = recordRequests((request) => {
    if (request.line === "PUT /api/me/reminders") {
      const body = JSON.parse(request.body ?? "{}");
      me.reminder_times = body.times.map((t: string) => `${t}:00`).sort();
      return Response.json({ reminder_times: me.reminder_times });
    }
    return Response.json(me);
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Wired />
    </QueryClientProvider>,
  );

  expect(await screen.findByDisplayValue("07:00")).toBeVisible();
  expect(screen.getByText(/add Praystill to your Home Screen/)).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "Add another time" }));
  expect(await screen.findByDisplayValue("21:00")).toBeVisible();
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const puts = () => requests.filter((r) => r.line === "PUT /api/me/reminders");
  expect(JSON.parse(puts()[0].body ?? "")).toEqual({ times: ["07:00", "21:00"], time_zone: zone });

  // Changing a time saves when the picker is left, not on every turn of the wheel.
  const morning = screen.getByDisplayValue("07:00");
  fireEvent.change(morning, { target: { value: "06:30" } });
  fireEvent.change(morning, { target: { value: "06:45" } });
  expect(puts()).toHaveLength(1);
  fireEvent.blur(morning);
  await waitFor(() => expect(puts()).toHaveLength(2));
  expect(JSON.parse(puts()[1].body ?? "").times).toEqual(["21:00", "06:45"]);
  expect(await screen.findByDisplayValue("06:45")).toBeVisible();

  fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[1]);
  await waitFor(() => expect(puts()).toHaveLength(3));
  expect(JSON.parse(puts()[2].body ?? "").times).toEqual(["06:45"]);
  await waitFor(() => expect(screen.queryByDisplayValue("21:00")).toBeNull());
});
