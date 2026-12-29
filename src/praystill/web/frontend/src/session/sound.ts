import type { BellName, Timeline } from "./timeline";

const RATE = 24000;
// Loaded when first played, so a prayer fetches only its own voice's clips.
const files = import.meta.glob<string>("../assets/audio/**/*.mp3", {
  query: "?url",
  import: "default",
});

/** A clip is a bundled file such as "male/guide", or a recording's URL on the server. */
async function urlOf(clip: string) {
  if (clip.startsWith("/")) return clip;
  const file = files[`../assets/audio/${clip}.mp3`];
  if (!file) throw new Error(`No clip ${clip}`);
  return file();
}

const BELLS: Record<BellName, { pitch: number; strike: number; partials: number[][] }> = {
  Bowl: {
    pitch: 174,
    strike: 0.05,
    partials: [
      [1, 1, 9],
      [1.006, 0.7, 9],
      [2.74, 0.45, 6],
      [5.18, 0.18, 3.2],
      [8.2, 0.07, 1.6],
    ],
  },
  Chapel: {
    pitch: 392,
    strike: 0.006,
    partials: [
      [0.5, 0.6, 6],
      [1, 0.8, 4.5],
      [1.19, 0.5, 3.6],
      [1.5, 0.28, 2.6],
      [2, 0.55, 2.6],
      [2.52, 0.2, 1.4],
      [3.01, 0.16, 1.1],
    ],
  },
  Handbell: {
    pitch: 1046,
    strike: 0.006,
    partials: [
      [1, 0.7, 3.2],
      [1.002, 0.4, 3],
      [3, 0.22, 1.3],
      [5.4, 0.06, 0.5],
    ],
  },
};

function strike(ctx: BaseAudioContext, name: BellName, at: number, volume = 0.2) {
  const { pitch, strike, partials } = BELLS[name];
  for (const [ratio, level, ring] of partials) {
    const tone = ctx.createOscillator();
    const gain = ctx.createGain();
    tone.frequency.value = pitch * ratio;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level * volume, at + strike);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + ring);
    tone.connect(gain).connect(ctx.destination);
    tone.start(at);
    tone.stop(at + ring);
  }
}

function play(ctx: BaseAudioContext, buffer: AudioBuffer, from: number, dur: number, at: number) {
  const source = ctx.createBufferSource();
  const gain = ctx.createGain();
  source.buffer = buffer;
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(1, at + 0.015);
  gain.gain.setValueAtTime(1, at + dur - 0.03);
  gain.gain.linearRampToValueAtTime(0, at + dur);
  source.connect(gain).connect(ctx.destination);
  source.start(at, from, dur);
}

const decoded = new Map<string, Promise<AudioBuffer>>();
function load(clip: string) {
  let buffer = decoded.get(clip);
  if (!buffer) {
    buffer = urlOf(clip)
      .then((url) => fetch(url, { credentials: "same-origin" }))
      .then((r) => {
        if (!r.ok) throw new Error(`Could not load ${clip}`);
        return r.arrayBuffer();
      })
      .then((data) => new OfflineAudioContext(1, 1, RATE).decodeAudioData(data));
    buffer.catch(() => decoded.delete(clip));
    decoded.set(clip, buffer);
  }
  return buffer;
}

function wav(samples: Float32Array) {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(at + i, s.charCodeAt(i));
  };
  text(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++)
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 32767, true);
  return new Blob([view], { type: "audio/wav" });
}

let nothing: string | undefined;
export function silent() {
  nothing ??= URL.createObjectURL(wav(new Float32Array(RATE / 10)));
  return nothing;
}

/**
 * Stitches a whole prayer into one audio file, silence included. A phone keeps playing a file
 * with its screen locked; it stops sound that a page makes live.
 */
export async function stitch(timeline: Timeline, bell: BellName) {
  const ctx = new OfflineAudioContext(1, Math.ceil(timeline.total * RATE), RATE);
  const clips = new Set(timeline.sounds.flatMap((s) => ("clip" in s ? [s.clip] : [])));
  const buffers = new Map(
    await Promise.all([...clips].map(async (c) => [c, await load(c)] as const)),
  );
  for (const s of timeline.sounds) {
    if ("bell" in s) strike(ctx, bell, s.start);
    else {
      const buffer = buffers.get(s.clip);
      if (buffer) play(ctx, buffer, s.at, Math.min(s.dur, buffer.duration - s.at), s.start);
    }
  }
  return wav((await ctx.startRendering()).getChannelData(0));
}

/** Sounds made by touch, on top of the file. */
let live: AudioContext | undefined;
export const touch = {
  wake() {
    live ??= new AudioContext();
    return live.resume();
  },
  bell(name: BellName, volume?: number) {
    this.wake();
    if (live) strike(live, name, live.currentTime + 0.02, volume);
  },
  async phrase(clip: string, from: number, dur: number) {
    const buffer = await load(clip);
    await this.wake();
    if (live) play(live, buffer, from, dur, live.currentTime + 0.02);
  },
};
