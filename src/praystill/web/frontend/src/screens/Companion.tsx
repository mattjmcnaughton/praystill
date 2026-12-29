import { type UseQueryResult, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import { Screen } from "../Wall";
import { StreamDropped } from "../lib/agentStream";
import type {
  Backend,
  Conversation,
  ConversationSummary,
  Me,
  ToolCall,
  Turn,
} from "../lib/backend";
import { sendOnEnter } from "../lib/composerKeys";
import { Bar, BarButton, Heading, Note, Top } from "../ui";

// What each tool did, as the person reads it: done, under way, and refused or failed.
const TOOLS: Record<string, [string, string, string]> = {
  read_profile: ["Read your settings", "Reading your settings", "Could not read your settings"],
  set_voice: ["Changed your reader", "Changing your reader", "Could not change your reader"],
  list_books: ["Looked through the books", "Looking through the books", "Could not list the books"],
  read_chapter: ["Read a chapter", "Reading a chapter", "Could not read the chapter"],
  search_scripture: ["Searched scripture", "Searching scripture", "Could not search scripture"],
  list_passages: ["Looked at the passages", "Looking at the passages", "Could not list passages"],
  read_passage: ["Read a passage", "Reading a passage", "Could not read the passage"],
  choose_passage: ["Chose a passage", "Choosing a passage", "Could not choose the passage"],
  record_passage: ["Recorded a passage", "Recording a passage", "Could not record the passage"],
  list_prayers: ["Read your prayers", "Reading your prayers", "Could not read your prayers"],
  save_prayer: ["Saved a prayer", "Saving a prayer", "Could not save the prayer"],
};
const toolLine = (tool: string, status: ToolCall["status"] | "running") => {
  const [done, doing, failed] = TOOLS[tool] ?? ["Used a tool", "Using a tool", "A tool failed"];
  return status === "running" ? `${doing}…` : status === "done" ? done : failed;
};

const STARTERS = [
  "Find a passage for a week of worry",
  "How do I begin the examen?",
  "Choose a psalm for tonight",
];

type LiveCall = Omit<ToolCall, "status"> & { status: ToolCall["status"] | "running" };
/** The reply as it arrives: its tools so far, and its words. */
type Pending = {
  text: string;
  tools: LiveCall[];
  reply: string;
};

/**
 * Talk with the companion about prayer and scripture. With no conversation
 * open it offers a few ways to begin and the latest conversations; all of them
 * are listed, to open, rename or delete, behind Earlier.
 */
export function Companion({
  backend,
  me,
  onPray,
  onBack,
  onAgents,
  onSettings,
}: {
  backend: Backend;
  me?: Me;
  /** Opens a passage the companion chose, ready to pray. */
  onPray?: (passageId: number) => void;
  onBack?: () => void;
  /** Where the companion's mode and the privacy of prayers are set. */
  onAgents?: () => void;
  onSettings?: () => void;
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState<string | null>(null);
  const [listing, setListing] = useState(false);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [error, setError] = useState<string | null>(null);

  const settings = useQuery({ queryKey: ["agent-settings"], queryFn: backend.agentSettings });
  const earlier = useQuery({
    queryKey: ["conversations"],
    queryFn: backend.conversations,
    enabled: open === null || listing,
  });
  const talk = useQuery({
    queryKey: ["conversation", open],
    queryFn: () => backend.conversation(open as string),
    enabled: open !== null && pending === null,
    // A reply whose stream dropped keeps running on the server until it is saved.
    refetchInterval: (q) => (q.state.data?.turns.at(-1)?.status === "running" ? 3000 : false),
  });
  const turns = open && talk.data?.id === open ? talk.data.turns : [];
  const hasKey = Boolean(me?.model_key_hint);

  const scroller = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: follow each new piece of the reply.
  useEffect(() => {
    const box = scroller.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [turns.length, pending?.reply, pending?.tools.length]);
  // The list begins at the newest conversation; a conversation, at its last turn.
  useEffect(() => {
    const box = scroller.current;
    if (box) box.scrollTop = listing ? 0 : box.scrollHeight;
  }, [listing]);

  const send = async (text: string) => {
    if (!text.trim() || pending) return;
    const id = open ?? crypto.randomUUID();
    setOpen(id);
    setError(null);
    setDraft("");
    setPending({ text, tools: [], reply: "" });
    const change = (f: (p: Pending) => Pending) => setPending((p) => (p ? f(p) : p));
    try {
      const end = await backend.sendTurn(
        id,
        { id: crypto.randomUUID(), text },
        {
          onToolStart: (tool) =>
            change((p) => ({ ...p, tools: [...p.tools, { tool, status: "running" }] })),
          onTool: ({ tool, status, passage }) =>
            change((p) => {
              const i = p.tools.findIndex((t) => t.tool === tool && t.status === "running");
              const tools = [...p.tools];
              if (i >= 0) tools[i] = { tool, status, passage };
              else tools.push({ tool, status, passage });
              return { ...p, tools };
            }),
          onText: (delta) => change((p) => ({ ...p, reply: p.reply + delta })),
        },
      );
      if (end.type === "error") setError(end.message);
    } catch (e) {
      // A dropped stream leaves the reply running on the server; read it again below.
      if (!(e instanceof StreamDropped)) {
        setError(e instanceof Error ? e.message : "The message was not sent. Try again.");
        setDraft(text);
        setPending(null);
        // Nothing was saved, so a first message leaves no conversation to show.
        if (open === null) setOpen(null);
        return;
      }
    }
    // The companion may have chosen or recorded a passage, or changed the reader.
    queryClient.invalidateQueries({ queryKey: ["me"], exact: true });
    queryClient.invalidateQueries({ queryKey: ["passages"] });
    queryClient.invalidateQueries({ queryKey: ["conversations"] });
    const saved = await backend.conversation(id).catch(() => null);
    if (saved) queryClient.setQueryData(["conversation", id], saved);
    setPending(null);
  };

  const fresh = open === null;
  const privateNote = settings.data && !settings.data.agent_reads_prayers && (
    <Note>
      Your prayers are private from the companion.{" "}
      <button type="button" onClick={onAgents} className="underline underline-offset-4">
        Change
      </button>
    </Note>
  );

  return (
    <Screen light={{ hour: 14.5 }}>
      <Top left="Companion" right={open && !listing ? talk.data?.title : undefined} />
      <div className={fresh || listing ? "" : "hidden wide:block"}>
        <Heading>
          {listing
            ? "Your conversations"
            : fresh
              ? "What would you like help with?"
              : "Your companion"}
        </Heading>
        {fresh && !listing && (
          <p className="mt-3 max-w-[300px] text-[15px] text-dim wide:max-w-[520px]">
            It knows the three practices and the Berean Standard Bible, and can choose and record a
            passage for you.
          </p>
        )}
      </div>

      <div
        ref={scroller}
        aria-live="polite"
        className="space -mx-8 mt-6 min-h-0 flex-1 overflow-y-auto px-8 wide:mx-0 wide:w-[400px] wide:self-end wide:px-0"
      >
        {listing ? (
          <Conversations
            backend={backend}
            list={earlier}
            open={open}
            onOpen={(id) => {
              setOpen(id);
              setError(null);
              setListing(false);
            }}
            onDeleted={(id) => {
              if (id === open) setOpen(null);
            }}
          />
        ) : fresh ? (
          <div className="flex min-h-full flex-col justify-end">
            {earlier.data && earlier.data.length > 0 && (
              <nav aria-label="Earlier conversations" className="mb-6 border-b border-rule">
                <p className="mb-1 text-[15px] text-dim">Earlier</p>
                {earlier.data.slice(0, 3).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setOpen(c.id)}
                    className="block w-full truncate border-t border-rule py-3 text-left text-[17px] underline-offset-[6px] hover:underline"
                  >
                    {c.title}
                  </button>
                ))}
              </nav>
            )}
            {hasKey && (
              <nav aria-label="Ways to begin">
                {STARTERS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => send(s)}
                    className="block w-full border-t border-rule py-3 text-left text-[19px] font-light underline-offset-[6px] hover:underline"
                  >
                    {s}
                  </button>
                ))}
              </nav>
            )}
          </div>
        ) : (
          <ol className="flex flex-col gap-5 pb-2">
            {talk.isPending && !pending && <Note>Loading…</Note>}
            {talk.isError && !pending && <Note alert>This conversation could not be loaded.</Note>}
            {turns.map((t) => (
              <TurnItem key={t.id} turn={t} onPray={onPray} />
            ))}
            {pending && (
              <>
                <TurnItem
                  turn={{ author: "person", text: pending.text, status: "done", tool_calls: [] }}
                />
                <TurnItem
                  turn={{
                    author: "agent",
                    text: pending.reply,
                    status: "running",
                    tool_calls: pending.tools,
                  }}
                />
              </>
            )}
          </ol>
        )}
      </div>

      <div className={listing ? "hidden" : "mb-3 mt-3"}>
        {error && <Note alert>{error}</Note>}
        {!hasKey && me ? (
          <Note>
            The companion answers with your own OpenRouter key.{" "}
            <button type="button" onClick={onSettings} className="underline underline-offset-4">
              Add it in Settings
            </button>
          </Note>
        ) : (
          <>
            <form
              className="mt-2 flex items-end gap-3 border-t border-rule pt-2"
              onSubmit={(e) => {
                e.preventDefault();
                send(draft);
              }}
            >
              <textarea
                aria-label="Message to the companion"
                rows={1}
                value={draft}
                placeholder="Ask about a passage or a practice"
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => sendOnEnter(e, () => send(draft))}
                className="max-h-36 min-h-[46px] min-w-0 flex-1 resize-none bg-transparent py-3 text-[17px] leading-snug [field-sizing:content] placeholder:text-dim focus:outline-none"
              />
              <button
                type="submit"
                disabled={!draft.trim() || pending !== null}
                className="min-h-[46px] min-w-[88px] shrink-0 text-right text-[16px] underline underline-offset-4 disabled:text-dim disabled:no-underline"
              >
                {pending ? "Answering…" : "Send"}
              </button>
            </form>
            {privateNote}
          </>
        )}
      </div>

      <Bar>
        <BarButton onClick={listing ? () => setListing(false) : onBack}>Back</BarButton>
        {!listing && (!fresh || (earlier.data?.length ?? 0) > 0) && (
          <BarButton onClick={() => pending || setListing(true)}>Earlier</BarButton>
        )}
        {(listing || !fresh) && (
          <BarButton
            onClick={() => {
              if (pending) return;
              setOpen(null);
              setError(null);
              setListing(false);
            }}
          >
            New conversation
          </BarButton>
        )}
      </Bar>
    </Screen>
  );
}

/**
 * Every conversation, newest first. Edit opens one row to rename it or, after
 * asking, delete it; deleting archives it on the server, out of every list.
 */
function Conversations({
  backend,
  list,
  open,
  onOpen,
  onDeleted,
}: {
  backend: Backend;
  list: UseQueryResult<ConversationSummary[]>;
  open: string | null;
  onOpen: (id: string) => void;
  onDeleted: (id: string) => void;
}) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [title, setTitle] = useState("");
  const change = useMutation({
    mutationFn: ({ id, ...c }: { id: string; title?: string; archived?: boolean }) =>
      backend.changeConversation(id, c),
    onSuccess: (saved, { id, archived }) => {
      setEditing(null);
      if (archived) onDeleted(id);
      else
        queryClient.setQueryData<Conversation>(["conversation", id], (c) =>
          c ? { ...c, title: saved.title } : c,
        );
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["conversations"] }),
  });
  const edit = (c: ConversationSummary | null) => {
    setEditing(c?.id ?? null);
    setTitle(c?.title ?? "");
    setDeleting(false);
    change.reset();
  };
  const action =
    "min-h-[44px] shrink-0 text-[16px] underline underline-offset-4 disabled:text-dim disabled:no-underline";

  if (list.isPending) return <Note>Loading…</Note>;
  if (list.isError) return <Note alert>Your conversations could not be loaded.</Note>;
  return (
    <div className="flex min-h-full flex-col justify-end">
      {list.data.length === 0 && (
        <Note>No conversations yet. Each one you begin is kept here.</Note>
      )}
      <ul aria-label="Conversations" className="border-b border-rule">
        {list.data.map((c) =>
          editing === c.id ? (
            <li key={c.id} className="border-t border-rule py-2">
              {deleting ? (
                <fieldset aria-label={`Delete ${c.title}`}>
                  <p className="pt-2 text-[17px] leading-snug">Delete “{c.title}”?</p>
                  <p className="text-[14px] text-dim">It will be gone from your conversations.</p>
                  <div className="flex gap-6">
                    <button
                      type="button"
                      className={action}
                      disabled={change.isPending}
                      onClick={() => change.mutate({ id: c.id, archived: true })}
                    >
                      {change.isPending ? "Deleting…" : "Delete"}
                    </button>
                    <button type="button" className={action} onClick={() => setDeleting(false)}>
                      Keep
                    </button>
                  </div>
                </fieldset>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (title.trim() === c.title) edit(null);
                    else if (title.trim()) change.mutate({ id: c.id, title: title.trim() });
                  }}
                  onKeyDown={(e) => e.key === "Escape" && edit(null)}
                >
                  <input
                    aria-label="Name of the conversation"
                    // biome-ignore lint/a11y/noAutofocus: the field Edit just opened.
                    autoFocus
                    value={title}
                    maxLength={120}
                    onChange={(e) => setTitle(e.target.value)}
                    className="min-h-[46px] w-full bg-transparent text-[17px] underline decoration-1 underline-offset-[6px] focus:outline-none"
                  />
                  <div className="flex gap-6">
                    <button
                      type="submit"
                      className={action}
                      disabled={!title.trim() || change.isPending}
                    >
                      {change.isPending ? "Saving…" : "Save"}
                    </button>
                    <button type="button" className={action} onClick={() => setDeleting(true)}>
                      Delete
                    </button>
                    <button type="button" className={action} onClick={() => edit(null)}>
                      Cancel
                    </button>
                  </div>
                </form>
              )}
              {change.isError && (
                <Note alert>
                  {deleting ? "It was not deleted." : "The new name was not saved."} Try again.
                </Note>
              )}
            </li>
          ) : (
            <li key={c.id} className="flex items-center gap-4 border-t border-rule">
              <button
                type="button"
                aria-current={c.id === open ? "true" : undefined}
                onClick={() => onOpen(c.id)}
                className="group min-w-0 flex-1 py-3 text-left"
              >
                <span className="block truncate text-[17px] underline-offset-[6px] group-hover:underline">
                  {c.title}
                </span>
                <span className="block text-[14px] text-dim">
                  {c.id === open ? "Open now · " : ""}
                  {when(c.last_turn_at)}
                </span>
              </button>
              <button
                type="button"
                aria-label={`Edit ${c.title}`}
                className="min-h-[44px] shrink-0 text-[16px] text-dim underline-offset-4 hover:text-ink hover:underline"
                onClick={() => edit(c)}
              >
                Edit
              </button>
            </li>
          ),
        )}
      </ul>
    </div>
  );
}

/** When a conversation was last used: a time today, then a day, then a date. */
function when(iso: string, now = new Date()) {
  const d = new Date(iso);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const ago = Math.round((day(now) - day(d)) / 864e5);
  if (ago <= 0)
    return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).toLowerCase();
  if (ago === 1) return "Yesterday";
  if (ago < 7) return d.toLocaleDateString("en-US", { weekday: "long" });
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: d.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
}

function TurnItem({
  turn,
  onPray,
}: {
  turn: Pick<Turn, "author" | "text" | "status"> & { tool_calls: LiveCall[] };
  onPray?: (passageId: number) => void;
}) {
  if (turn.author === "person")
    return (
      <li className="self-end max-w-[85%] whitespace-pre-wrap border-r border-current pr-3 text-right text-[17px] leading-snug">
        {turn.text}
      </li>
    );
  // A passage chosen and then recorded is one passage.
  const chosen = new Map(
    turn.tool_calls.flatMap(({ passage: p }) => (p ? [[p.id, p.reference] as const] : [])),
  );
  const waiting = turn.status === "running" && !turn.text && turn.tool_calls.length === 0;
  return (
    <li>
      {turn.tool_calls.length > 0 && (
        <ul className="mb-2 text-[14px] text-dim">
          {turn.tool_calls.map((c, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a tool can run twice in one reply.
            <li key={i}>{toolLine(c.tool, c.status)}</li>
          ))}
        </ul>
      )}
      {waiting && <p className="text-[15px] text-dim">Thinking…</p>}
      {turn.text && <Reply text={turn.text} />}
      {onPray && chosen.size > 0 && (
        <div className="mt-4 border-b border-rule">
          {[...chosen].map(([id, reference]) => (
            <button
              key={id}
              type="button"
              onClick={() => onPray(id)}
              className="block min-h-[46px] w-full border-t border-rule py-3 text-left text-[19px] underline decoration-1 underline-offset-[6px]"
            >
              Pray {reference}
            </button>
          ))}
        </div>
      )}
      {turn.status === "failed" && (
        <p className="mt-1 text-[14px] text-dim">This reply did not finish.</p>
      )}
    </li>
  );
}

/** The companion's words: paragraphs, simple lists and **bold**, nothing else. */
export function Reply({ text }: { text: string }) {
  return (
    <div className="space-y-3 text-[19px] font-light leading-[1.4]">
      {text
        .trim()
        .split(/\n{2,}/)
        .flatMap((block) => {
          // Runs of list lines become lists; the lines between them, paragraphs.
          const runs: { list: boolean; lines: string[] }[] = [];
          for (const line of block.split("\n")) {
            const list = BULLET.test(line);
            const last = runs.at(-1);
            if (last?.list === list) last.lines.push(line);
            else runs.push({ list, lines: [line] });
          }
          return runs;
        })
        .map(({ list, lines }, i) =>
          list ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: the blocks never reorder.
            <ul key={i} className="space-y-1">
              {lines.map((l, j) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: the lines never reorder.
                <li key={j} className="pl-5 -indent-5">
                  {/^\s*\d/.test(l) ? `${l.match(/\d+/)?.[0]}. ` : "– "}
                  {inline(l.replace(BULLET, ""))}
                </li>
              ))}
            </ul>
          ) : (
            // biome-ignore lint/suspicious/noArrayIndexKey: the blocks never reorder.
            <p key={i}>
              {lines.map((l, j) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: the lines never reorder.
                <Fragment key={j}>
                  {j > 0 && <br />}
                  {inline(l)}
                </Fragment>
              ))}
            </p>
          ),
        )}
    </div>
  );
}

const BULLET = /^\s*([-*•]|\d+\.)\s+/;

const inline = (line: string): ReactNode[] =>
  line.split(/(\*\*[^*]+\*\*)/).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: the parts never reorder.
      <strong key={i} className="font-semibold">
        {part.slice(2, -2)}
      </strong>
    ) : (
      part.replace(/(^|\s)\*([^*]+)\*/g, "$1$2")
    ),
  );
