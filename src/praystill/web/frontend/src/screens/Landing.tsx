import { type ReactNode, useRef, useState } from "react";
import { Screen } from "../Wall";
import { examenSteps, movements, passages, starters } from "../content";
import { Button, Note, Row } from "../ui";
import type { Practice } from "./Opening";

export type Guest = {
  /** The account that just signed in is not on the list. */
  refused?: boolean;
  onSignIn?: () => void;
};

const starterCount = starters.flatMap((g) => g.passages).length;

// The light on the wall as each section is read: the page is one day.
const HOURS = [7.2, 9.5, 13, 18.6, 21.4];

/**
 * What someone who is not signed in sees first. They can pray from here; scrolling moves
 * the light from morning to night, past each way of praying, to what signing in adds.
 */
export function Landing({
  refused,
  onSignIn,
  onChoose,
}: Guest & { onChoose?: (p: Practice) => void }) {
  const [hour, setHour] = useState(HOURS[0]);
  const page = useRef<HTMLDivElement>(null);
  const follow = () => {
    const el = page.current;
    if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const middles = [...el.querySelectorAll("section")].map(
      (s) => s.offsetTop + s.offsetHeight / 2 - el.clientHeight / 2,
    );
    // The last section may be too short to reach the middle of the window.
    middles[middles.length - 1] = Math.min(
      middles[middles.length - 1],
      el.scrollHeight - el.clientHeight,
    );
    const next = middles.findIndex((m) => m > el.scrollTop);
    if (next === 0) return setHour(HOURS[0]);
    if (next < 0) return setHour(HOURS[HOURS.length - 1]);
    const along = (el.scrollTop - middles[next - 1]) / (middles[next] - middles[next - 1]);
    setHour(HOURS[next - 1] + along * (HOURS[next] - HOURS[next - 1]));
  };
  const psalm = passages[0];

  return (
    <Screen light={{ hour }}>
      <div
        ref={page}
        onScroll={follow}
        className="absolute inset-0 overflow-y-auto px-[--pad] text-ink transition-colors duration-500"
      >
        <section className="flex min-h-full flex-col pb-8 pt-[max(2rem,calc(env(safe-area-inset-top)+1rem))]">
          <header className="flex items-center justify-between text-[17px]">
            <span className="font-semibold">Praystill</span>
            <button
              type="button"
              onClick={onSignIn}
              className="min-h-11 underline decoration-1 underline-offset-[6px]"
            >
              Sign in
            </button>
          </header>
          {refused && (
            <Note alert>
              That account is not on the list yet. Ask whoever invited you to add your email
              address. You can still pray here.
            </Note>
          )}
          <h1 className="mt-12 text-[54px] font-light leading-[1.02] tracking-[-0.025em] wide:mt-16 wide:text-[clamp(80px,9.5vw,136px)]">
            Be still,
            <br />
            and pray.
          </h1>
          <p className="mt-5 max-w-[300px] text-[19px] leading-[1.4] wide:mt-8 wide:max-w-[440px] wide:text-[23px]">
            Scripture read slowly, room for silence, and a bell to bring you back.
          </p>
          <div className="min-h-10 flex-1" />
          <div className="wide:w-[400px] wide:self-end">
            <p className="mb-3 text-[15px]">Begin now. You don’t need an account.</p>
            <nav aria-label="Ways to pray">
              <Row
                title="Lectio divina"
                note="with scripture"
                onClick={() => onChoose?.("lectio")}
              />
              <Row
                title="Contemplative prayer"
                note="one word"
                onClick={() => onChoose?.("word")}
              />
              <Row title="Examen" note="your day" onClick={() => onChoose?.("examen")} />
            </nav>
          </div>
        </section>

        <Way
          title="Lectio divina"
          action="Choose a passage"
          onBegin={() => onChoose?.("lectio")}
          shown={
            <>
              <p className="text-[21px] leading-[1.42] wide:text-[27px]">
                {psalm.phrases.map((p, i) => (
                  <span
                    key={p.at}
                    className={`block -indent-7 ${p.indent ? "pl-12" : "pl-7"} ${i === psalm.phrases.length - 1 ? "underline decoration-[1.5px] underline-offset-[6px]" : ""}`}
                  >
                    {p.text}
                  </span>
                ))}
              </p>
              <p className="mt-3 pl-0 text-[15px] text-dim">{psalm.ref}</p>
            </>
          }
        >
          <p>
            Hear a short passage four times, with a longer silence after each reading. Keep the
            phrase that stays with you.
          </p>
          <p className="mt-3 text-[16px] text-dim">
            {movements.join(", ")}. 10 to 20 minutes, with {starterCount} parables, psalms and other
            passages ready to pray.
          </p>
        </Way>

        <Way
          title="Contemplative prayer"
          action="Choose a word"
          onBegin={() => onChoose?.("word")}
          shown={
            <p className="text-[84px] font-light leading-none tracking-[-0.03em] wide:text-[clamp(110px,13vw,190px)]">
              peace
            </p>
          }
        >
          <p>
            Also called centering prayer. Choose one word, rest in silence with God, and touch the
            wall to ring a bell when your mind wanders.
          </p>
          <p className="mt-3 text-[16px] text-dim">10, 20 or 30 minutes.</p>
        </Way>

        <Way
          title="Examen"
          action="Look back on today"
          onBegin={() => onChoose?.("examen")}
          shown={
            <ol className="text-[24px] font-light leading-tight wide:text-[34px]">
              {examenSteps.map((s) => (
                <li key={s.id} className="border-t border-rule py-3 wide:py-4">
                  {s.title}
                </li>
              ))}
            </ol>
          }
        >
          <p>
            Walk back through the day with God in five steps. Follow the guide with your eyes
            closed, or move the light through your day at your own pace.
          </p>
          <p className="mt-3 text-[16px] text-dim">
            5 to 15 minutes, with gentle stretches if you like.
          </p>
        </Way>

        <section className="flex min-h-[90%] flex-col justify-end pb-[max(2rem,calc(env(safe-area-inset-bottom)+1rem))] pt-24">
          <div className="wide:grid wide:grid-cols-[1fr_400px] wide:items-end wide:gap-16">
            <h2 className="max-w-[9em] text-balance text-[40px] font-light leading-[1.08] tracking-[-0.02em] wide:text-[clamp(56px,6vw,88px)]">
              Sign in to keep what you pray
            </h2>
            <div className="mt-8 wide:mt-0">
              <ul className="mb-6 text-[17px] leading-snug">
                {[
                  "Your prayers, and the phrases you keep",
                  "The whole Bible to read, and verses to memorize",
                  "Any passage recorded for you to pray with",
                  "A companion to help you find a passage",
                ].map((line) => (
                  <li key={line} className="border-t border-rule py-3">
                    {line}
                  </li>
                ))}
              </ul>
              <Button onClick={onSignIn}>Sign in</Button>
              <Note>Accounts are by invitation for now.</Note>
            </div>
          </div>
          <footer className="mt-16 flex flex-wrap justify-between gap-x-8 gap-y-2 border-t border-rule pt-4 text-[14px] text-dim">
            <span>Scripture is the Berean Standard Bible, in the public domain.</span>
            <a
              href="https://github.com/mattjmcnaughton/praystill"
              className="underline underline-offset-4"
            >
              Source on GitHub
            </a>
          </footer>
        </section>
      </div>
    </Screen>
  );
}

/** One way of praying: what it is and a way in, beside a piece of it as the app shows it. */
const Way = ({
  title,
  action,
  onBegin,
  shown,
  children,
}: {
  title: string;
  action: string;
  onBegin: () => void;
  shown: ReactNode;
  children: ReactNode;
}) => (
  <section className="flex min-h-full flex-col justify-center gap-10 py-20 wide:grid wide:grid-cols-[1fr_400px] wide:items-center wide:gap-16">
    <div>{shown}</div>
    <div>
      <h2 className="text-[31px] font-light leading-[1.15] tracking-[-0.012em] wide:text-[40px]">
        {title}
      </h2>
      <div className="mb-6 mt-3 text-[19px] leading-[1.4]">{children}</div>
      <Button onClick={onBegin}>{action}</Button>
    </div>
  </section>
);
