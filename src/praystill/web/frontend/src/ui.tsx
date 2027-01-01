import { type ReactNode, useEffect, useRef } from "react";
import type { Phrase } from "./content";

/** The whole window. A short desktop window scrolls instead of crowding the wall. */
export const Page = ({ children }: { children: ReactNode }) => (
  <div className="relative h-[--app-h] w-full overflow-hidden wide:min-h-[640px]">{children}</div>
);

export const Top = ({ left, right }: { left: string; right?: string }) => (
  <p className="flex justify-between text-sm text-dim">
    <span>{left}</span>
    <span>{right}</span>
  </p>
);

export const Heading = ({ children }: { children: ReactNode }) => (
  <h1 className="mt-7 text-balance text-[31px] font-light leading-[1.15] tracking-[-0.012em] wide:mt-14 wide:max-w-[640px] wide:text-[52px] wide:leading-[1.08]">
    {children}
  </h1>
);

/** Something the guide says, set large on the wall. */
export const Said = ({ children }: { children: ReactNode }) => (
  <p className="mt-16 max-w-[290px] text-balance text-[27px] font-light leading-[1.28] wide:max-w-[680px] wide:text-[48px] wide:leading-[1.18]">
    {children}
  </p>
);

export const Button = ({
  children,
  onClick,
  disabled,
}: { children: ReactNode; onClick?: () => void; disabled?: boolean }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    className="min-h-[52px] w-full rounded-[3px] border border-current text-[17px] transition-colors enabled:hover:bg-ink/10 disabled:border-rule disabled:text-dim"
  >
    {children}
  </button>
);

export const Bar = ({ children }: { children: ReactNode }) => (
  <div className="flex min-h-[52px] items-center justify-between border-t border-rule">
    {children}
  </div>
);
export const BarButton = ({ children, onClick }: { children: ReactNode; onClick?: () => void }) => (
  <button
    type="button"
    onClick={onClick}
    className="min-h-[52px] min-w-11 text-left text-[17px] underline-offset-[6px] hover:underline last:[&:not(:first-child)]:text-right"
  >
    {children}
  </button>
);

export function Row({
  title,
  note,
  onClick,
}: { title: string; note: string; onClick?: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex w-full items-baseline justify-between gap-3 border-t border-rule py-4 text-left"
    >
      <span className="text-2xl font-light tracking-[-0.01em] decoration-1 underline-offset-[6px] group-hover:underline">
        {title}
      </span>
      <span className="shrink-0 text-[15px] text-dim">{note}</span>
    </button>
  );
}

/** A native picker, which on a phone opens the system's wheel. */
export function Select<T extends string | number>({
  label,
  options,
  value,
  onChange,
  disabled,
}: {
  label: string;
  options: [T, string][];
  value: T;
  onChange?: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex min-h-[46px] items-center border-t border-rule">
      <span className="w-[92px] shrink-0 text-[15px] text-dim">{label}</span>
      <select
        value={String(value)}
        disabled={disabled}
        onChange={(e) => {
          const picked = options.find(([v]) => String(v) === e.target.value);
          if (picked) onChange?.(picked[0]);
        }}
        className="min-h-[46px] min-w-0 flex-1 appearance-none bg-transparent text-[17px] font-semibold underline decoration-[1.5px] underline-offset-[6px] disabled:text-dim"
      >
        {options.map(([v, text]) => (
          <option key={v} value={String(v)}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

/** A quiet line under a control: an error, or what something will cost. */
export const Note = ({ children, alert }: { children: ReactNode; alert?: boolean }) => (
  <p className="mt-2 text-[15px] leading-snug" role={alert ? "alert" : undefined}>
    {children}
  </p>
);

export function Choice<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: { label: string; options: [T, string][]; value: T; onChange?: (v: T) => void }) {
  return (
    <fieldset className="flex items-start border-t border-rule">
      <legend className="float-left w-[92px] shrink-0 text-[15px] leading-[46px] text-dim">
        {label}
      </legend>
      <div className="flex flex-1 flex-wrap">
        {options.map(([v, text]) => (
          <button
            key={v}
            type="button"
            aria-pressed={v === value}
            onClick={() => onChange?.(v)}
            className="mr-3.5 min-h-[46px] last:mr-0 min-w-6 text-left text-[16px] text-dim underline-offset-[6px] hover:text-ink aria-pressed:font-semibold aria-pressed:text-ink aria-pressed:underline aria-pressed:decoration-[1.5px]"
          >
            {text}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * The passage on the wall. `shown` reveals it phrase by phrase as it is read. A long one
 * scrolls, and `begun`, how many phrases have been read, keeps the reader's place in view.
 */
export function Passage({
  phrases,
  shown = phrases.length,
  begun,
  kept,
  onKeep,
}: {
  phrases: Phrase[];
  shown?: number;
  begun?: number;
  kept?: number | null;
  onKeep?: (i: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (begun) box.current?.children[begun - 1]?.scrollIntoView({ block: "nearest" });
  }, [begun]);
  return (
    <div
      ref={box}
      className="-mx-2 mt-11 min-h-0 overflow-y-auto scroll-smooth px-2 pb-8 [mask-image:linear-gradient(#000_calc(100%-2rem),transparent)] motion-reduce:scroll-auto text-[20px] leading-[1.42] wide:max-w-[720px] wide:text-[27px]"
    >
      {phrases.map((p, i) => {
        const look = `block scroll-mb-10 text-left transition-opacity duration-700 motion-reduce:transition-none ${onKeep ? "decoration-1 underline-offset-[6px] hover:underline" : ""} ${p.indent ? "pl-12" : "pl-7"} -indent-7 ${i < shown ? "" : "opacity-0"} ${kept === i ? "underline decoration-[1.5px] underline-offset-[6px]" : ""}`;
        return onKeep ? (
          <button
            key={p.at}
            type="button"
            aria-pressed={kept === i}
            onClick={() => onKeep(i)}
            className={`${look} w-full`}
          >
            {p.text}
          </button>
        ) : (
          <span key={p.at} className={look}>
            {p.text}
          </span>
        );
      })}
    </div>
  );
}

/** `guest`: nobody is signed in, so nothing is saved. */
export type SaveState = "saving" | "saved" | "failed" | "guest" | undefined;

/** Whether the prayer just prayed is saved. Never claims it before the server confirms. */
export const Saved = ({ state }: { state: SaveState }) => (
  <p className="mb-3 min-h-6 text-[15px] text-dim" aria-live="polite">
    {state === "saving" && "Saving this prayer…"}
    {state === "saved" && "Saved to your prayers."}
    {state === "failed" && "Not confirmed as saved. Check Your prayers."}
    {state === "guest" && "Not saved, because you are not signed in."}
  </p>
);
