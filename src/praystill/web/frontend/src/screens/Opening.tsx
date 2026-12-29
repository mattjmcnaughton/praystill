import type { ReactNode } from "react";
import { Screen } from "../Wall";
import { quotes } from "../content";
import { Bar, BarButton, Row, Top } from "../ui";

export type Practice = "lectio" | "word" | "examen";

export function Opening({
  time = "morning",
  kept,
  keptWhen = "this morning",
  passage = "Psalm 130",
  now,
  onChoose,
  onSettings,
  onHistory,
  onCompanion,
  reading = "John 1",
  due = 0,
  onRead,
  onMemorize,
  routine,
}: {
  time?: "morning" | "evening";
  /** The phrase kept from today's lectio, once there is one. */
  kept?: string;
  keptWhen?: string;
  passage?: string;
  /** The real date and time. Stories leave it out and show a fixed one. */
  now?: Date;
  onChoose?: (p: Practice) => void;
  onSettings?: () => void;
  onHistory?: () => void;
  onCompanion?: () => void;
  /** Where reading picks up, such as John 15:4. */
  reading?: string;
  /** Passages due in today's review. */
  due?: number;
  onRead?: () => void;
  onMemorize?: () => void;
  /** The routine for this part of the day, above the single practices. */
  routine?: ReactNode;
}) {
  const morning = time === "morning";
  const quote = quotes[time];
  const examen = (
    <Row
      title="Examen"
      note={morning ? "this evening" : "your day"}
      onClick={() => onChoose?.("examen")}
    />
  );
  return (
    <Screen light={{ hour: morning ? 7.2 : 18.7 }}>
      <Top
        left={now ? now.toLocaleDateString("en-US", { weekday: "long" }) : "Monday"}
        right={
          now
            ? now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).toLowerCase()
            : morning
              ? "7:10 am"
              : "6:40 pm"
        }
      />
      <p className="mt-[72px] max-w-[285px] text-[24px] font-light leading-[1.32] wide:max-w-[720px] wide:text-[44px] wide:leading-[1.2]">
        {quote.text}
      </p>
      <p className="mt-3 text-[15px] text-dim">{quote.ref}</p>
      <div className="space flex-1" />
      {kept && (
        <p className="mb-5 text-[16px] leading-snug">
          <span className="block text-sm text-dim">Kept {keptWhen}</span>
          {kept}
        </p>
      )}
      {routine}
      <nav aria-label="Ways to pray and read">
        {!morning && examen}
        <Row title="Lectio divina" note={passage} onClick={() => onChoose?.("lectio")} />
        <Row title="Contemplative prayer" note="one word" onClick={() => onChoose?.("word")} />
        {morning && examen}
        <Row title="Read" note={reading} onClick={onRead} />
        <Row title="Memorize" note={due ? `${due} today` : "nothing due"} onClick={onMemorize} />
      </nav>
      <Bar>
        <BarButton onClick={onHistory}>Your prayers</BarButton>
        {onCompanion && <BarButton onClick={onCompanion}>Companion</BarButton>}
        <BarButton onClick={onSettings}>Settings</BarButton>
      </Bar>
    </Screen>
  );
}
