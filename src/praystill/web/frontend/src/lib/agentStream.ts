// The companion's reply, read as server-sent events from a POST, as in Koach.
// `EventSource` cannot POST, so this reads the response body itself.
//
// A stream ends one of three ways:
// - a `done` or `error` event: the reply is saved as done or failed;
// - `StreamDropped`: the connection ended first, as iOS ends a backgrounded
//   Home Screen app's fetch. The reply keeps running on the server and is
//   saved, so the caller reads the conversation again;
// - an `ApiError` before the stream starts: nothing ran, such as a reply
//   already on its way.
import { ApiError, csrfToken, readSession } from "./api";
import type { ToolCall } from "./backend";

export type ToolEvent = { type: "tool" } & ToolCall;
export type DoneEvent = { type: "done"; turn_id: string; text: string };
export type ErrorEvent = { type: "error"; message: string; text: string };
type StreamEvent =
  | { type: "tool_start"; tool: string }
  | ToolEvent
  | { type: "text"; delta: string }
  | DoneEvent
  | ErrorEvent;

export type StreamHandlers = {
  /** A tool has begun; it shows live until its `onTool`. */
  onToolStart?: (tool: string) => void;
  onTool?: (event: ToolEvent) => void;
  onText?: (delta: string) => void;
};

/** The connection ended before the reply did; the reply may still be running. */
export class StreamDropped extends Error {
  constructor() {
    // Never the browser's own words: Safari says only "Load failed".
    super("The connection dropped before the reply arrived.");
    this.name = "StreamDropped";
  }
}

/**
 * Send the person's message and follow the reply until it ends. Sending the
 * same `id` again never runs the reply twice, so a stale CSRF token is renewed
 * and the message sent once more.
 */
export async function sendTurn(
  conversationId: string,
  turn: { id: string; text: string },
  handlers: StreamHandlers,
): Promise<DoneEvent | ErrorEvent> {
  const send = (token: string | undefined) =>
    fetch(`/api/conversations/${conversationId}/turns`, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
        ...(token ? { "X-CSRF-Token": token } : {}),
      },
      body: JSON.stringify(turn),
    });
  let response: Response;
  try {
    response = await send(csrfToken());
    if (response.status === 401 || response.status === 403)
      response = await send((await readSession()).csrf_token);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(0, "network_error", "http", "The message didn't reach the server.");
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const detail =
      typeof body?.detail === "string" ? body.detail : "The companion could not answer. Try again.";
    throw new ApiError(response.status, `API error: ${response.status}`, "http", detail);
  }
  if (response.body === null) throw new StreamDropped();
  return readEvents(response.body, handlers);
}

/** Read events until the last one. Frames end at a blank line. Exported for tests. */
export async function readEvents(
  body: ReadableStream<Uint8Array>,
  handlers: StreamHandlers,
): Promise<DoneEvent | ErrorEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try {
        chunk = await reader.read();
      } catch {
        throw new StreamDropped();
      }
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true }).replace(/\r\n?/g, "\n");
      for (let end = buffer.indexOf("\n\n"); end !== -1; end = buffer.indexOf("\n\n")) {
        const event = parseFrame(buffer.slice(0, end));
        buffer = buffer.slice(end + 2);
        if (event === null) continue;
        if (event.type === "done" || event.type === "error") return event;
        if (event.type === "tool_start") handlers.onToolStart?.(event.tool);
        else if (event.type === "tool") handlers.onTool?.(event);
        else if (event.type === "text") handlers.onText?.(event.delta);
      }
    }
  } finally {
    reader.cancel().catch(() => {});
  }
  throw new StreamDropped();
}

function parseFrame(frame: string): StreamEvent | null {
  const data = frame
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(line.startsWith("data: ") ? 6 : 5))
    .join("\n");
  if (data === "") return null;
  try {
    const event = JSON.parse(data) as StreamEvent;
    return typeof event?.type === "string" ? event : null;
  } catch {
    return null;
  }
}
