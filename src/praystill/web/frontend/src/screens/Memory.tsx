import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Screen } from "../Wall";
import type { Backend, Memory, MemoryCard, MemoryItem, Verse, Verses } from "../lib/backend";
import { today } from "../lib/backend";
import { Bar, BarButton, Button, Heading, Note, Top } from "../ui";

/** The six panes of the window, lit one for each review that needed no help. */
export const Panes = ({ lit }: { lit: number }) => (
  <span className="panes" role="img" aria-label={`${lit} of 6 panes lit`}>
    {[0, 1, 2, 3, 4, 5].map((i) => (
      <i key={i} className={i < lit ? "on" : ""} />
    ))}
  </span>
);

const DAY = 86_400_000;
const daysUntil = (on: string, from = today()) =>
  Math.round((Date.parse(on) - Date.parse(from)) / DAY);

/** When a passage comes back, in words: "today", "in 4 days", "known". */
export function when(item: MemoryItem, from = today()): string {
  if (!item.due_on) return "after the part before";
  const n = daysUntil(item.due_on, from);
  if (n <= 0) return item.reviews ? "today" : "new";
  if (item.step === 6) return "known";
  if (n === 1) return "tomorrow";
  if (n < 14) return `in ${n} days`;
  if (n < 60) return `in ${Math.round(n / 7)} weeks`;
  return `in ${Math.round(n / 30)} months`;
}

const NUMBERS = [
  "No",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
];
const count = (n: number) => NUMBERS[n] ?? String(n);

/** About how long a review takes: three minutes for a new passage, one for each other. */
export const minutes = (cards: MemoryCard[]) => cards.reduce((m, c) => m + (c.reviews ? 1 : 3), 0);

/** Today's review and every passage being memorized. */
export function MemoryHome({
  backend,
  onBegin,
  onRead,
  onAdd,
  onBack,
}: {
  backend: Backend;
  onBegin?: (cards: MemoryCard[]) => void;
  onRead?: (item: MemoryItem) => void;
  onAdd?: () => void;
  onBack?: () => void;
}) {
  const queryClient = useQueryClient();
  const memory = useQuery({ queryKey: ["memory"], queryFn: backend.memory });
  const [open, setOpen] = useState<number | null>(null);
  const [sure, setSure] = useState(false);
  const forget = useMutation({
    mutationFn: backend.forget,
    onSuccess: (_, id) => {
      queryClient.setQueryData<Memory>(
        ["memory"],
        (m) =>
          m && { due: m.due.filter((c) => c.id !== id), items: m.items.filter((i) => i.id !== id) },
      );
      setOpen(null);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["memory"], exact: true });
      queryClient.invalidateQueries({ queryKey: ["me"], exact: true });
    },
  });
  const due = memory.data?.due ?? [];
  const items = memory.data?.items ?? [];
  const fresh = due.some((c) => c.reviews === 0);
  const next = items.find((i) => i.due_on && daysUntil(i.due_on) > 0);

  const heading = !memory.data
    ? " "
    : due.length
      ? `${count(due.length)} passage${due.length > 1 ? "s" : ""} today`
      : items.length
        ? "Nothing to review today"
        : "Nothing to memorize yet";
  const sub = due.length
    ? `About ${minutes(due)} minute${minutes(due) > 1 ? "s" : ""}${fresh ? (due.length > 1 ? ", one of them new." : ", learning it for the first time.") : "."}`
    : next
      ? `Next, ${next.reference}, ${when(next)}.`
      : items.length
        ? ""
        : "While you read, select verses and choose Memorize.";

  return (
    <Screen light={{ hour: 7.6 }}>
      <Top left="Memorize" />
      <Heading>{heading}</Heading>
      <p className="mt-2 text-[15px] leading-snug text-dim wide:text-[20px]">{sub}</p>
      {memory.isError && <Note alert>Your passages could not be loaded.</Note>}
      <div className="mt-6 wide:w-[320px]">
        {due.length > 0 && <Button onClick={() => onBegin?.(due)}>Begin</Button>}
        {memory.data && !items.length && <Button onClick={onAdd}>Open the Bible</Button>}
      </div>
      <div className="space min-h-4 flex-1" />
      <div className="-mx-8 min-h-0 overflow-y-auto px-8 [mask-image:linear-gradient(#000_calc(100%-1.5rem),transparent)] wide:mx-0 wide:max-h-[62dvh] wide:px-0">
        {items.map((item) => (
          <div key={item.id} className="border-t border-rule">
            <button
              type="button"
              aria-expanded={open === item.id}
              onClick={() => {
                setSure(false);
                setOpen(open === item.id ? null : item.id);
              }}
              className="group flex min-h-[52px] w-full items-center justify-between gap-3 py-2 text-left"
            >
              <span className="text-[19px] font-light group-hover:underline group-hover:underline-offset-[6px]">
                {item.reference}
              </span>
              <span className="flex shrink-0 items-center gap-3 text-[15px] text-dim">
                {when(item)} <Panes lit={item.step} />
              </span>
            </button>
            {open === item.id && (
              <div className="flex justify-between pb-2 text-[16px]">
                <button
                  type="button"
                  className="min-h-11 underline-offset-[5px] hover:underline"
                  onClick={() => onRead?.(item)}
                >
                  Read it in context
                </button>
                <button
                  type="button"
                  disabled={forget.isPending}
                  className="min-h-11 underline-offset-[5px] hover:underline disabled:text-dim"
                  onClick={() => (sure ? forget.mutate(item.id) : setSure(true))}
                >
                  {forget.isPending
                    ? "Stopping…"
                    : sure
                      ? "Yes, stop memorizing"
                      : "Stop memorizing"}
                </button>
              </div>
            )}
          </div>
        ))}
        {forget.isError && <Note alert>It was not removed. Try again.</Note>}
      </div>
      <Bar>
        <BarButton onClick={onBack}>Back</BarButton>
        <BarButton onClick={onAdd}>Add a passage</BarButton>
      </Bar>
    </Screen>
  );
}

/**
 * Queue verses selected while reading: the passage, what the next weeks look
 * like, and whether to learn it now or later.
 */
export function Queue({
  backend,
  sel,
  reference,
  verses,
  onLearn,
  onMemory,
  onBack,
}: {
  backend: Backend;
  sel: Verses;
  reference: string;
  verses: Verse[];
  onLearn?: (cards: MemoryCard[]) => void;
  onMemory?: () => void;
  onBack?: () => void;
}) {
  const queryClient = useQueryClient();
  const [now, setNow] = useState(false);
  const queue = useMutation({
    mutationFn: () => backend.memorize(sel),
    onSuccess: ({ cards }) => {
      queryClient.invalidateQueries({ queryKey: ["memory"], exact: true });
      queryClient.invalidateQueries({ queryKey: ["me"], exact: true });
      const first = cards.find((c) => c.reviews === 0 && c.due_on);
      if (now && first) onLearn?.([first]);
    },
  });
  const parts = queue.data?.cards.length ?? 0;
  const done = queue.isSuccess && !now;
  const few = verses.length <= 3;
  return (
    <Screen light={{ hour: 7.6 }}>
      <Top left="Memorize" right={`${verses.length} verse${verses.length > 1 ? "s" : ""}`} />
      <Heading>{reference}</Heading>
      <div className="mt-5 min-h-0 overflow-y-auto text-[18px] leading-[1.45] [mask-image:linear-gradient(#000_calc(100%-1.5rem),transparent)] wide:max-w-[min(640px,calc(100%-460px))] wide:text-[24px]">
        {verses.map((v) => (
          <p key={v.verse} className="mb-2">
            <sup className="mr-1 text-[11px] text-dim">{v.verse}</sup>
            {v.text}
          </p>
        ))}
      </div>
      <div className="space min-h-4 flex-1" />
      <div className="side">
        <ul className="text-[15px]">
          <li className="flex justify-between border-t border-rule py-2">
            <span>Today</span>
            <span className="text-dim">
              {few ? "learn it, about 3 minutes" : "learn the first part"}
            </span>
          </li>
          <li className="flex justify-between border-t border-rule py-2">
            <span>Tomorrow, then in 3 days</span>
            <span className="text-dim">short reviews</span>
          </li>
          <li className="flex justify-between border-t border-rule py-2">
            <span>Then a week, two, a month</span>
            <span className="text-dim">sooner if it slips</span>
          </li>
        </ul>
        {!few && (
          <p className="mt-2 text-[14px] leading-snug text-dim">
            Longer passages are learned in parts of two or three verses, each starting once the one
            before has two panes lit.
          </p>
        )}
        <div className="mt-3 min-h-[52px]" aria-live="polite">
          {queue.isError ? (
            <Note alert>{queue.error.message}</Note>
          ) : done ? (
            <p className="flex min-h-[52px] items-center text-[16px]">
              {parts > 1
                ? `Added in ${parts} parts, learned one after another.`
                : "Added to your passages."}
            </p>
          ) : (
            <Button
              disabled={queue.isPending}
              onClick={() => {
                setNow(true);
                queue.mutate();
              }}
            >
              {queue.isPending && now ? "Adding…" : "Learn it now"}
            </Button>
          )}
        </div>
        <Bar>
          <BarButton onClick={onBack}>Back</BarButton>
          {done ? (
            <BarButton onClick={onMemory}>Memorize</BarButton>
          ) : (
            <BarButton
              onClick={() => {
                if (queue.isPending) return;
                setNow(false);
                queue.mutate();
              }}
            >
              {queue.isPending && !now ? "Adding…" : "Add for later"}
            </BarButton>
          )}
        </Bar>
      </div>
    </Screen>
  );
}
