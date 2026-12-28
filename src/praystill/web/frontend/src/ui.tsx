import type { ReactNode } from "react";
import type { Phrase } from "./content";

/** A phone on a wide window; the whole window on an actual phone. */
export const Phone = ({ children }: { children: ReactNode }) => (
  <div className="grid min-h-dvh place-items-center bg-[#e9e8e5] sm:py-6">
    <div className="relative h-dvh w-full overflow-hidden sm:h-[844px] sm:w-[390px] sm:rounded-[46px] sm:shadow-[0_0_0_1px_#0002]">
      {children}
    </div>
  </div>
);

export const Top = ({ left, right }: { left: string; right?: string }) => (
  <p className="flex justify-between text-sm text-dim">
    <span>{left}</span>
    <span>{right}</span>
  </p>
);

export const Heading = ({ children }: { children: ReactNode }) => (
  <h1 className="mt-7 text-balance text-[31px] font-light leading-[1.15] tracking-[-0.012em]">
    {children}
  </h1>
);

/** Something the guide says, set large on the wall. */
export const Said = ({ children }: { children: ReactNode }) => (
  <p className="mt-16 max-w-[290px] text-balance text-[27px] font-light leading-[1.28]">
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
    className="min-h-[52px] w-full rounded-[3px] border border-current text-[17px] disabled:border-rule disabled:text-dim"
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
    className="min-h-[52px] min-w-11 text-left text-[17px] last:[&:not(:first-child)]:text-right"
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
      className="flex w-full items-baseline justify-between gap-3 border-t border-rule py-4 text-left"
    >
      <span className="text-2xl font-light tracking-[-0.01em]">{title}</span>
      <span className="shrink-0 text-[15px] text-dim">{note}</span>
    </button>
  );
}

export function Choice<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: { label: string; options: [T, string][]; value: T; onChange?: (v: T) => void }) {
  return (
    <fieldset className="flex items-center border-t border-rule">
      <legend className="float-left w-[92px] shrink-0 text-[15px] text-dim">{label}</legend>
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          aria-pressed={v === value}
          onClick={() => onChange?.(v)}
          className="mr-4 min-h-[46px] last:mr-0 min-w-6 text-left text-[16px] text-dim underline-offset-[6px] aria-pressed:font-semibold aria-pressed:text-ink aria-pressed:underline aria-pressed:decoration-[1.5px]"
        >
          {text}
        </button>
      ))}
    </fieldset>
  );
}

/** The passage on the wall. `shown` reveals it phrase by phrase as it is read. */
export function Passage({
  phrases,
  shown = phrases.length,
  kept,
  onKeep,
}: { phrases: Phrase[]; shown?: number; kept?: number | null; onKeep?: (i: number) => void }) {
  return (
    <div className="mt-11 text-[20px] leading-[1.42]">
      {phrases.map((p, i) => {
        const look = `block text-left transition-opacity duration-700 motion-reduce:transition-none ${p.indent ? "pl-12" : "pl-7"} -indent-7 ${i < shown ? "" : "opacity-0"} ${kept === i ? "underline decoration-[1.5px] underline-offset-[6px]" : ""}`;
        return onKeep ? (
          <button
            key={p.text}
            type="button"
            aria-pressed={kept === i}
            onClick={() => onKeep(i)}
            className={`${look} w-full`}
          >
            {p.text}
          </button>
        ) : (
          <span key={p.text} className={look}>
            {p.text}
          </span>
        );
      })}
    </div>
  );
}
