import { useCallback, useEffect, useRef, useState } from "react";
import { silent, stitch } from "./sound";
import type { BellName, Placed, Timeline } from "./timeline";

export type Now = { cue: Placed; into: number; through: number };

/** Plays one prayer. The screen is worked out from the file's position and nothing else. */
export function usePlayer(onEnd: () => void) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [timeline, setTimeline] = useState<Timeline | null>(null);
  const [time, setTime] = useState(0);
  const [paused, setPaused] = useState(false);
  const ending = useRef(onEnd);
  ending.current = onEnd;
  const run = useRef(0);

  const stop = useCallback(() => {
    run.current++;
    audio.current?.pause();
    setTimeline(null);
    setTime(0);
    setPaused(false);
  }, []);

  useEffect(() => stop, [stop]);

  const start = async (next: Timeline, bell: BellName) => {
    stop();
    const mine = run.current;
    const el = new Audio();
    audio.current = el;
    // iPhones allow sound only from a touch, so this element starts before the file is ready.
    el.src = silent();
    el.play().catch(() => {});
    const url = URL.createObjectURL(await stitch(next, bell));
    if (mine !== run.current) return URL.revokeObjectURL(url);
    el.src = url;
    const release = () => URL.revokeObjectURL(url);
    const tick = () => {
      if (mine !== run.current) return release();
      setTime(el.currentTime);
      if (el.ended) {
        release();
        ending.current();
      } else setTimeout(tick, 80);
    };
    await el.play();
    setTimeline(next);
    tick();
  };

  const pause = (on: boolean) => {
    if (on) audio.current?.pause();
    else audio.current?.play();
    setPaused(on);
  };
  const seek = (to: number) => {
    if (audio.current) audio.current.currentTime = to;
    setTime(to);
    pause(false);
  };

  let now: Now | null = null;
  if (timeline) {
    const cue = timeline.cues.findLast((c) => c.start <= time) ?? timeline.cues[0];
    now = { cue, into: time - cue.start, through: time / timeline.total };
  }
  return { now, timeline, paused, start, stop, pause, seek };
}
