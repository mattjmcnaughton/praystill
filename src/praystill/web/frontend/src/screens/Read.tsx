import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Screen } from "../Wall";
import type { Backend, Book, Me, Verse, Verses } from "../lib/backend";
import { useConfirmedWrite } from "../lib/writes";
import { Bar, BarButton, Heading, Note, Row, Top } from "../ui";

export type Chapter = { book: string; chapter: number };

const forever = { staleTime: Number.POSITIVE_INFINITY };

/** The chapter before or after this one, across the ends of books. */
export function neighbour(books: Book[], at: Chapter, by: 1 | -1): Chapter | null {
  const i = books.findIndex((b) => b.code === at.book);
  if (i < 0) return null;
  const chapter = at.chapter + by;
  if (chapter >= 1 && chapter <= books[i].chapters) return { book: at.book, chapter };
  const other = books[i + by];
  if (!other) return null;
  return { book: other.code, chapter: by === 1 ? 1 : other.chapters };
}

export const verseRange = (first: number, last: number) =>
  first === last ? `${first}` : `${first}–${last}`;

/**
 * A whole chapter on the wall. Scrolling keeps your place without a button;
 * `mark` is where you stopped last time, drawn as a short bar before that verse.
 * Tap a verse to select it, and a second to make a range.
 */
export function Reader({
  backend,
  at,
  mark,
  openAt,
  onChapter,
  onBooks,
  onMemorize,
  onPray,
  praying,
  prayError,
  onBack,
  backLabel = "Back",
}: {
  backend: Backend;
  at: Chapter;
  /** The verse to open at and mark, when it is in this chapter. */
  mark?: number | null;
  /** A verse to open at without marking it, such as a highlight. */
  openAt?: number | null;
  onChapter?: (at: Chapter) => void;
  onBooks?: () => void;
  onMemorize?: (sel: Verses, reference: string, verses: Verse[]) => void;
  onPray?: (sel: Verses) => void;
  praying?: boolean;
  prayError?: string | null;
  onBack?: () => void;
  /** In a routine, reading ends with Done. */
  backLabel?: string;
}) {
  const queryClient = useQueryClient();
  const books = useQuery({ queryKey: ["books"], queryFn: backend.books, ...forever });
  const verses = useQuery({
    queryKey: ["chapter", at.book, at.chapter],
    queryFn: () => backend.chapter(at.book, at.chapter),
    ...forever,
  });
  const lit = useQuery({
    queryKey: ["highlights", at.book, at.chapter],
    queryFn: () => backend.chapterHighlights(at.book, at.chapter),
  });
  const highlight = useConfirmedWrite({
    write: ({ verses, on }: { verses: number[]; on: boolean }) =>
      backend.highlight(at.book, at.chapter, verses, on),
    queryKey: ["highlights", at.book, at.chapter],
    apply: (_: number[] | undefined, reply: number[]) => reply,
  });
  const place = useMutation({
    mutationFn: backend.keepPlace,
    onSuccess: (reading) =>
      queryClient.setQueryData<Me>(["me"], (me) => (me ? { ...me, reading } : me)),
  });

  const [sel, setSel] = useState<[number, number] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const kept = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const book = books.data?.find((b) => b.code === at.book);
  const name = book?.common_name ?? at.book;
  const refName = book?.name ?? at.book;
  const shown = verses.data ?? [];

  // Open at the marked verse, or the top of a chapter chosen afresh.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once each time a chapter arrives.
  useEffect(() => {
    setSel(null);
    setNote(null);
    const el = box.current;
    if (!el || !verses.data) return;
    const verse = openAt ?? mark;
    const target = verse ? el.querySelector<HTMLElement>(`[data-v="${verse}"]`) : null;
    el.scrollTop = target ? target.offsetTop - el.offsetTop - 8 : 0;
    save();
  }, [verses.data]);
  useEffect(() => () => clearTimeout(timer.current), []);

  /** The first verse still in view is where you are. Saved once you stop for a moment. */
  function save() {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const el = box.current;
      if (!el) return;
      const top = el.scrollTop + el.offsetTop + 12;
      const first = [...el.querySelectorAll<HTMLElement>("[data-v]")].find(
        (v) => v.offsetTop + v.offsetHeight > top,
      );
      if (!first) return;
      const verse = Number(first.dataset.v);
      const key = `${at.book} ${at.chapter}:${verse}`;
      if (kept.current === key) return;
      kept.current = key;
      place.mutate({ book: at.book, chapter: at.chapter, verse });
    }, 1200);
  }

  const tap = (v: number) => {
    setNote(null);
    if (sel && sel[0] === sel[1] && sel[0] !== v)
      setSel([Math.min(v, sel[0]), Math.max(v, sel[0])]);
    else if (sel && sel[0] === v && sel[1] === v) setSel(null);
    else setSel([v, v]);
  };
  const inSel = (v: number) => !!sel && v >= sel[0] && v <= sel[1];
  const chosen = sel ? shown.filter((v) => inSel(v.verse)) : [];
  const reference = sel ? `${refName} ${at.chapter}:${verseRange(sel[0], sel[1])}` : "";
  const allLit = chosen.length > 0 && chosen.every((v) => lit.data?.includes(v.verse));
  const range: Verses | null = sel
    ? { book: at.book, chapter: at.chapter, first: sel[0], last: sel[1] }
    : null;

  const go = (by: 1 | -1) => {
    const next = books.data && neighbour(books.data, at, by);
    if (next) onChapter?.(next);
  };

  return (
    <Screen light={{ hour: 7.4 }}>
      <Top left="Read" right="Berean Standard Bible" />
      <Heading>
        <span className="wide:text-[44px]">
          {name} {at.chapter}
        </span>
      </Heading>
      {verses.isError && <Note alert>This chapter could not be loaded.</Note>}
      <div
        ref={box}
        onScroll={save}
        className="-mx-2 mt-3 min-h-0 flex-1 overflow-y-auto px-2 pb-10 pt-3 text-[19px] leading-[1.56] [mask-image:linear-gradient(transparent,#000_20px,#000_calc(100%-3rem),transparent)] wide:max-w-[min(660px,calc(100%-460px))] wide:text-[22px] wide:leading-[1.6]"
      >
        {paragraphs(shown).map((group) =>
          group[0].lines ? (
            <div key={group[0].verse} className="my-3">
              {group.map((v) => (
                <VerseText
                  key={v.verse}
                  v={v}
                  lit={!!lit.data?.includes(v.verse)}
                  selected={inSel(v.verse)}
                  marked={mark === v.verse}
                  onTap={tap}
                >
                  {v.lines?.map((line, i) => (
                    <span
                      // biome-ignore lint/suspicious/noArrayIndexKey: a verse's lines never move.
                      key={i}
                      className={`block ${line.indent ? "pl-12" : "pl-6"} -indent-6`}
                    >
                      {i === 0 && <Num v={v} marked={mark === v.verse} />}
                      <span className="vs">{line.text}</span>
                    </span>
                  ))}
                </VerseText>
              ))}
            </div>
          ) : (
            <p key={group[0].verse} className="my-3">
              {group.map((v) => (
                <VerseText
                  key={v.verse}
                  v={v}
                  lit={!!lit.data?.includes(v.verse)}
                  selected={inSel(v.verse)}
                  marked={mark === v.verse}
                  onTap={tap}
                >
                  <Num v={v} marked={mark === v.verse} />
                  <span className="vs">{v.text}</span>{" "}
                </VerseText>
              ))}
            </p>
          ),
        )}
      </div>
      <div className="side">
        {range ? (
          <div className="border-t border-rule pt-3">
            <p className="flex justify-between text-[15px]">
              <span>{reference}</span>
              <button type="button" className="min-h-11 text-dim" onClick={() => setSel(null)}>
                Clear
              </button>
            </p>
            <div className="flex justify-between">
              <Action
                pressed={allLit}
                disabled={highlight.isPending}
                onClick={() => {
                  highlight.mutate({ verses: chosen.map((v) => v.verse), on: !allLit });
                  setSel(null);
                }}
              >
                Highlight
              </Action>
              <Action onClick={() => onMemorize?.(range, reference, chosen)}>Memorize</Action>
              <Action disabled={praying} onClick={() => onPray?.(range)}>
                {praying ? "Opening…" : "Pray with it"}
              </Action>
              <Action
                onClick={() => {
                  const text = chosen.map((v) => v.text).join(" ");
                  navigator.clipboard
                    ?.writeText(`${text}\n${reference} (BSB)`)
                    .then(() => setNote("Copied with its reference."))
                    .catch(() => setNote("This browser would not copy it."));
                }}
              >
                Copy
              </Action>
            </div>
            <p className="min-h-6 text-[14px] text-dim" aria-live="polite">
              {prayError ?? (highlight.isError ? "The highlight was not saved." : note)}
            </p>
          </div>
        ) : (
          <Bar>
            <BarButton onClick={onBack}>{backLabel}</BarButton>
            <BarButton onClick={onBooks}>Books</BarButton>
            <BarButton onClick={() => go(-1)}>‹ Before</BarButton>
            <BarButton onClick={() => go(1)}>Next ›</BarButton>
          </Bar>
        )}
      </div>
    </Screen>
  );
}

/** Prose verses run together in a paragraph; each verse of poetry stands alone. */
function paragraphs(verses: Verse[]): Verse[][] {
  const out: Verse[][] = [];
  for (const v of verses) {
    const last = out[out.length - 1];
    if (last && !last[0].lines && !v.lines) last.push(v);
    else out.push([v]);
  }
  return out;
}

const Num = ({ v, marked }: { v: Verse; marked: boolean }) => (
  <>
    {marked && (
      <i
        title="Where you stopped"
        className="mr-[5px] inline-block h-[1.05em] w-[3px] bg-current align-[-0.18em]"
      />
    )}
    <sup className="mr-[3px] text-[11px] font-medium text-dim">{v.verse}</sup>
  </>
);

function VerseText({
  v,
  lit,
  selected,
  marked,
  onTap,
  children,
}: {
  v: Verse;
  lit: boolean;
  selected: boolean;
  marked: boolean;
  onTap: (v: number) => void;
  children: ReactNode;
}) {
  const key = (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onTap(v.verse);
    }
  };
  return (
    <span
      data-v={v.verse}
      // biome-ignore lint/a11y/useSemanticElements: a verse wraps across lines within its paragraph, which a <button> cannot.
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={marked ? `Verse ${v.verse}, where you stopped` : undefined}
      onClick={() => onTap(v.verse)}
      onKeyDown={key}
      className={`cursor-pointer rounded-[2px] [&_.vs]:decoration-[1.5px] [&_.vs]:underline-offset-[6px] ${lit ? "[&_.vs]:lit" : ""} ${selected ? "[&_.vs]:underline" : ""}`}
    >
      {children}
    </span>
  );
}

const Action = ({
  children,
  pressed,
  disabled,
  onClick,
}: { children: ReactNode; pressed?: boolean; disabled?: boolean; onClick?: () => void }) => (
  <button
    type="button"
    aria-pressed={pressed}
    disabled={disabled}
    onClick={onClick}
    className="min-h-[52px] text-[17px] underline decoration-rule decoration-1 underline-offset-[6px] hover:decoration-current disabled:text-dim aria-pressed:font-semibold aria-pressed:decoration-current aria-pressed:decoration-[1.5px]"
  >
    {children}
  </button>
);

/** Every book, and the chapters of the one open. */
export function Books({
  backend,
  at,
  onOpen,
  onHighlights,
  onBack,
}: {
  backend: Backend;
  at: Chapter;
  onOpen?: (at: Chapter) => void;
  onHighlights?: () => void;
  onBack?: () => void;
}) {
  const books = useQuery({ queryKey: ["books"], queryFn: backend.books, ...forever });
  const [open, setOpen] = useState(at.book);
  const book = books.data?.find((b) => b.code === open);
  const list = useRef<HTMLDivElement>(null);
  return (
    <Screen light={{ hour: 7.4 }}>
      <Top left="Read" />
      <Heading>{book?.common_name ?? "Books"}</Heading>
      <p className="mt-2 text-[15px] text-dim">
        {book ? `${book.chapters} chapters` : " "}
        {book && open === at.book ? ` · you are in ${at.chapter}` : ""}
      </p>
      <div className="space min-h-4 flex-1" />
      <div
        ref={list}
        className="-mx-8 min-h-0 overflow-y-auto px-8 pb-6 [mask-image:linear-gradient(#000_calc(100%-2rem),transparent)] wide:mx-0 wide:max-h-[70dvh] wide:px-0"
      >
        {books.isError && <Note alert>The books could not be loaded.</Note>}
        <div className="grid grid-cols-7 border-t border-rule">
          {Array.from({ length: book?.chapters ?? 0 }, (_, i) => i + 1).map((c) => (
            <button
              key={c}
              type="button"
              aria-current={open === at.book && c === at.chapter ? "page" : undefined}
              onClick={() => onOpen?.({ book: open, chapter: c })}
              className="min-h-12 border-b border-rule text-[17px] hover:underline aria-[current=page]:font-semibold aria-[current=page]:underline aria-[current=page]:decoration-[1.5px] aria-[current=page]:underline-offset-[5px]"
            >
              {c}
            </button>
          ))}
        </div>
        <div className="mt-5">
          <Row title="Your highlights" note="newest first" onClick={onHighlights} />
          {books.data?.map((b) => (
            <Row
              key={b.code}
              title={b.common_name}
              note={b.code === open ? "open" : `${b.chapters}`}
              onClick={() => {
                setOpen(b.code);
                list.current?.scrollTo({ top: 0 });
              }}
            />
          ))}
        </div>
      </div>
      <Bar>
        <BarButton onClick={onBack}>Back</BarButton>
      </Bar>
    </Screen>
  );
}

/** Every verse the person has highlighted, newest first. */
export function Highlights({
  backend,
  onOpen,
  onBack,
}: {
  backend: Backend;
  onOpen?: (at: Chapter, verse: number) => void;
  onBack?: () => void;
}) {
  const list = useQuery({ queryKey: ["highlights"], queryFn: backend.highlights });
  return (
    <Screen light={{ hour: 7.4 }}>
      <Top left="Read" />
      <Heading>Your highlights</Heading>
      <div className="space min-h-4 flex-1" />
      <div className="-mx-8 min-h-0 overflow-y-auto px-8 pb-6 [mask-image:linear-gradient(#000_calc(100%-2rem),transparent)] wide:mx-0 wide:max-h-[70dvh] wide:px-0">
        {list.isError && <Note alert>Your highlights could not be loaded.</Note>}
        {list.data?.length === 0 && (
          <p className="border-t border-rule py-4 text-[17px]">
            Tap a verse while you read and choose Highlight. It will be listed here.
          </p>
        )}
        {list.data?.map((h) => (
          <button
            key={`${h.book}${h.chapter}:${h.verse}`}
            type="button"
            onClick={() => onOpen?.({ book: h.book, chapter: h.chapter }, h.verse)}
            className="group block w-full border-t border-rule py-3 text-left"
          >
            <span className="block text-[15px] text-dim">{h.reference}</span>
            <span className="line-clamp-2 text-[17px] leading-snug group-hover:underline group-hover:underline-offset-[5px]">
              {h.text}
            </span>
          </button>
        ))}
      </div>
      <Bar>
        <BarButton onClick={onBack}>Back</BarButton>
      </Bar>
    </Screen>
  );
}
