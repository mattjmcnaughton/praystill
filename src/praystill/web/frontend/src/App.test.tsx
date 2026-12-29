/**
 * The app against an in-memory server: choosing a passage nobody has recorded
 * in your voice, recording it once, and the way to Settings when you have no key.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "./App";
import { fakeBackend } from "./lib/fakeBackend";

function renderApp(backend = fakeBackend({ recordMs: 50 })) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <App backend={backend} />
    </QueryClientProvider>,
  );
  return backend;
}

const press = async (name: RegExp | string) =>
  fireEvent.click(await screen.findByRole("button", { name }));

describe("choosing a lectio passage", () => {
  it("records a passage new to your voice once, then lets you begin", async () => {
    renderApp();
    await press(/^Lectio divina/);
    await press(/^Words of Jesus/);
    await press(/^Rest for the weary/);

    expect(await screen.findByText(/costs about \d+¢ from your OpenRouter key/)).toBeVisible();
    await press("Record this passage");
    expect(
      await screen.findByRole("button", { name: "Recording this passage once" }),
    ).toBeDisabled();
    expect(await screen.findByRole("button", { name: "Begin" })).toBeEnabled();

    // It is saved for you now, and Back returns to the collection it came from.
    await press("Back");
    await press(/^Rest for the weary/);
    expect(await screen.findByRole("button", { name: "Begin" })).toBeEnabled();
  });

  it("sends someone without a key to Settings and back to their passage", async () => {
    renderApp(fakeBackend({ keyHint: null }));
    await press(/^Lectio divina/);
    await press(/^Words of Jesus/);
    await press(/^Rest for the weary/);
    await press("Add your OpenRouter key");
    expect(await screen.findByLabelText("OpenRouter key")).toBeVisible();

    await press("Back");
    expect(await screen.findByRole("heading", { name: "Matthew 11:28–30" })).toBeVisible();
  });
});
