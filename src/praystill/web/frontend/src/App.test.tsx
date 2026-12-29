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

describe("the companion", () => {
  const send = async (text: string) => {
    fireEvent.change(await screen.findByLabelText("Message to the companion"), {
      target: { value: text },
    });
    await press("Send");
  };

  it("answers with the tools it used, and keeps the conversation", async () => {
    renderApp(fakeBackend({ replyMs: 10 }));
    await press("Companion");
    expect(await screen.findByText(/Your prayers are private from the companion/)).toBeVisible();
    await send("Something short for tonight");

    expect(await screen.findByText("Searched scripture")).toBeVisible();
    expect(await screen.findByText(/Psalm 131 is short and quiet/)).toBeVisible();
    await screen.findByRole("button", { name: "Send" }, { timeout: 3000 });

    await press("New conversation");
    await press("Something short for tonight");
    expect(await screen.findByText(/Psalm 131 is short and quiet/)).toBeVisible();
    expect(screen.getByText("Read a passage")).toBeVisible();
  });

  it("opens a passage it chose, ready to pray", async () => {
    renderApp(fakeBackend({ replyMs: 10 }));
    await press("Companion");
    await send("Choose something short");
    fireEvent.click(
      await screen.findByRole("button", { name: "Pray Psalm 131" }, { timeout: 3000 }),
    );
    expect(await screen.findByRole("heading", { name: "Psalm 131" })).toBeVisible();
    expect(await screen.findByRole("button", { name: "Record this passage" })).toBeEnabled();
  });

  it("keeps a refused message to send again, and opens no conversation", async () => {
    const backend = fakeBackend();
    backend.sendTurn = async () => {
      throw new Error("A reply is already on its way.");
    };
    renderApp(backend);
    await press("Companion");
    await send("Is anyone there?");

    expect(await screen.findByRole("alert")).toHaveTextContent("A reply is already on its way.");
    expect(screen.getByLabelText("Message to the companion")).toHaveValue("Is anyone there?");
    expect(await screen.findByRole("navigation", { name: "Ways to begin" })).toBeVisible();
  });

  it("lets you share your prayers with the companion from its screen", async () => {
    const backend = renderApp();
    await press("Companion");
    await press("Change");
    const [companion] = await screen.findAllByRole("button", { name: "Shared" });
    fireEvent.click(companion);
    await screen.findByText(/The companion reads your prayers and kept phrases/);
    expect((await backend.agentSettings()).agent_reads_prayers).toBe(true);
    expect((await backend.agentSettings()).external_reads_prayers).toBe(false);
  });
});
