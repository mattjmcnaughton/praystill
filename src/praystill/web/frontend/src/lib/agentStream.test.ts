import { describe, expect, it, vi } from "vitest";
import { StreamDropped, readEvents } from "./agentStream";

const frame = (event: { type: string; [field: string]: unknown }) =>
  `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;

const stream = (pieces: Uint8Array[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const p of pieces) controller.enqueue(p);
      controller.close();
    },
  });

describe("reading the companion's reply", () => {
  it("reads frames cut anywhere, even inside a character", async () => {
    const whole =
      frame({ type: "tool_start", tool: "search_scripture" }) +
      frame({ type: "tool", tool: "search_scripture", status: "done" }) +
      frame({ type: "text", delta: "Be still, and know “that I am God”" }) +
      frame({ type: "done", turn_id: "t1", text: "Be still, and know “that I am God”" });
    const bytes = new TextEncoder().encode(whole);
    const quote = bytes.indexOf(0xe2);
    const cuts = [5, 40, 41, quote + 1, quote + 2, bytes.length - 3];
    const pieces = [0, ...cuts].map((from, i) => bytes.slice(from, cuts[i] ?? bytes.length));
    const onToolStart = vi.fn();
    const onTool = vi.fn();
    const onText = vi.fn();

    const end = await readEvents(stream(pieces), { onToolStart, onTool, onText });

    expect(end).toEqual({
      type: "done",
      turn_id: "t1",
      text: "Be still, and know “that I am God”",
    });
    expect(onToolStart).toHaveBeenCalledWith("search_scripture");
    expect(onTool).toHaveBeenCalledWith({ type: "tool", tool: "search_scripture", status: "done" });
    expect(onText).toHaveBeenCalledWith("Be still, and know “that I am God”");
  });

  it("says the stream dropped when it ends without done or error", async () => {
    const cut = new TextEncoder().encode(frame({ type: "text", delta: "Be still" }));
    await expect(readEvents(stream([cut]), {})).rejects.toBeInstanceOf(StreamDropped);
  });
});
