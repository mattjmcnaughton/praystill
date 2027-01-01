/**
 * The app against an in-memory server: choosing a passage nobody has recorded
 * in your voice, recording it once, and the way to Settings when you have no key.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "./App";
import { fakeBackend } from "./lib/fakeBackend";
import type { Guest } from "./screens/Landing";

function renderApp(backend = fakeBackend({ recordMs: 50 }), guest?: Guest) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <App backend={backend} guest={guest} />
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

describe("contemplative prayer with scripture", () => {
  it("opens with Psalm 131 until you choose another passage, recorded once like any other", async () => {
    renderApp();
    await press(/^Contemplative prayer/);
    expect(screen.queryByRole("button", { name: "Psalm 131" })).toBeNull();
    await press("begin");

    expect(await screen.findByRole("button", { name: "Psalm 131" })).toBeVisible();
    await press("Record this passage");
    expect(await screen.findByRole("button", { name: "Begin" })).toBeEnabled();

    // Choosing another passage comes back here, not to lectio.
    await press("Psalm 131");
    await press(/^Words of Jesus/);
    await press(/^Rest for the weary/);
    expect(await screen.findByRole("button", { name: "Matthew 11:28–30" })).toBeVisible();
    expect(screen.getByRole("button", { name: "begin" })).toHaveAttribute("aria-pressed", "true");
  });
});

describe("someone who is not signed in", () => {
  it("can choose a starter passage but no other verses, and comes back to the landing page", async () => {
    renderApp(undefined, {});
    await press(/^Lectio divina/);
    expect(await screen.findByRole("button", { name: /^Parables of Jesus/ })).toBeVisible();
    expect(screen.queryByRole("button", { name: /^Another passage/ })).toBeNull();
    await press("Back");
    expect(
      await screen.findByRole("heading", { name: "Sign in to keep what you pray" }),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: /^Read|^Memorize|Companion/ })).toBeNull();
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

  it("lists every conversation, to open, rename and delete", async () => {
    const backend = renderApp(
      fakeBackend({
        conversations: Array.from({ length: 7 }, (_, i) => ({
          id: `00000000-0000-4000-8000-00000000000${i}`,
          title: `Talk ${i}`,
          last_turn_at: `2026-12-2${i}T20:00:00Z`,
          turns: [],
        })),
      }),
    );
    await press("Companion");
    await press("Earlier");
    const list = await screen.findByRole("list", { name: "Conversations" });
    // Newest first, and more than the three under Earlier.
    expect(
      within(list)
        .getAllByRole("button", { name: /^Talk/ })
        .map((b) => b.textContent),
    ).toEqual([6, 5, 4, 3, 2, 1, 0].map((i) => expect.stringContaining(`Talk ${i}`)));

    await press("Edit Talk 2");
    fireEvent.change(screen.getByLabelText("Name of the conversation"), {
      target: { value: "Evening psalm" },
    });
    await press("Save");
    await press(/^Evening psalm/);
    expect(await screen.findByText("Evening psalm")).toBeVisible();

    await press("Earlier");
    await press("Edit Evening psalm");
    await press("Delete");
    await press("Delete");
    await waitFor(() => expect(screen.queryByText(/Evening psalm/)).toBeNull());
    expect((await backend.conversations()).map((c) => c.title)).not.toContain("Evening psalm");
    // The open conversation is gone, so Back leads to a new one.
    await press("Back");
    expect(
      await screen.findByRole("heading", { name: "What would you like help with?" }),
    ).toBeVisible();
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

describe("reading and memorizing", () => {
  it("queues verses chosen while reading and reviews them through to the end", async () => {
    renderApp();
    await press(/^Read/);
    await press("Books");
    await press("15");
    expect(await screen.findByRole("heading", { name: "John 15" })).toBeVisible();

    fireEvent.click(await screen.findByRole("button", { name: /^4/ }));
    fireEvent.click(await screen.findByRole("button", { name: /^5/ }));
    expect(await screen.findByText("John 15:4–5")).toBeVisible();
    await press("Highlight");
    expect(await screen.findByRole("button", { name: /^4/ })).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    fireEvent.click(await screen.findByRole("button", { name: /^4/ }));
    fireEvent.click(await screen.findByRole("button", { name: /^5/ }));
    await press("Memorize");
    await press("Learn it now");
    expect(await screen.findByText("New · John 15:4–5")).toBeVisible();

    // Answer every exercise: tap pieces until each is placed, take the first
    // word offered, and go on, until the review ends on its phrase.
    for (let i = 0; i < 12 && !screen.queryByText("Stay with it a minute"); i++) {
      await screen.findByRole("button", { name: "Stop" });
      for (let tries = 0; tries < 60 && !screen.queryByRole("button", { name: "Next" }); tries++) {
        const pieces = screen
          .queryAllByRole("button")
          .filter((b) => b.className.includes("border-t border-rule py-2"));
        if (!pieces.length) break;
        fireEvent.click(pieces[tries % pieces.length]);
      }
      const offered = screen
        .queryAllByRole("button", { name: /./ })
        .find((b) => b.hasAttribute("aria-keyshortcuts"));
      if (offered && !offered.hasAttribute("disabled")) fireEvent.click(offered);
      fireEvent.click(await screen.findByRole("button", { name: "Next" }));
    }
    expect(await screen.findByText("Stay with it a minute")).toBeVisible();
    // Learning it lights no pane and brings it back tomorrow, as the server confirmed.
    expect(await screen.findByText("tomorrow")).toBeVisible();
    expect(screen.getByRole("img", { name: "0 of 6 panes lit" })).toBeVisible();
  });
});

describe("routines", () => {
  it("skips the morning routine for today, turns it off, and prays a new one through", async () => {
    renderApp();
    expect(await screen.findByText("Lectio divina, then Memorize")).toBeVisible();
    await press("Not today");
    expect(await screen.findByText("Skipped today")).toBeVisible();
    await waitFor(() => expect(screen.getByRole("button", { name: "Undo" })).toBeEnabled());
    await press("Undo");
    expect(await screen.findByText("Your routine")).toBeVisible();

    // Off: home stops offering it, and it is still there to turn back on.
    await press(/^Morning/);
    await press("Edit");
    await press("off");
    await press("Done");
    expect(
      await screen.findByText("Off. Home doesn’t offer it, but you can begin it here."),
    ).toBeVisible();
    await press("Back");
    expect(await screen.findByRole("button", { name: "Your routines" })).toBeVisible();
    expect(screen.queryByText("Lectio divina, then Memorize")).toBeNull();

    await press("Your routines");
    await press(/^New routine/);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Morning reading" } });
    await press("morning");
    for (const practice of ["Memorize", "Read"]) {
      await press(/^Add a practice/);
      await press(new RegExp(`^${practice}`));
      if (practice === "Memorize") await press("reviews only");
      await press("Done");
    }
    await press("Move Read earlier");
    await press("Done");
    expect(await screen.findByRole("heading", { name: "Morning reading" })).toBeVisible();
    expect(screen.getByText("Read, then Memorize.")).toBeVisible();

    await press("Begin");
    await press("Done");
    expect(await screen.findByText("Your place is kept.")).toBeVisible();
    expect(screen.getByText("about 2 min · reviews only")).toBeVisible();
    await press("Go on");
    expect(await screen.findByRole("heading", { name: "Go in peace" })).toBeVisible();
    const done = within(screen.getByRole("list", { name: "Practices" }));
    expect(done.getByText("read")).toBeVisible();
    expect(done.getByText("nothing due")).toBeVisible();
    await press("Done");
    expect(await screen.findByText("Prayed today")).toBeVisible();
  });
});
