import type { CSSProperties, ReactNode } from "react";

/** Where the light is: an hour of the day, or how far through a prayer (0 to 1). */
export type Light = { hour: number } | { through: number };

const clamp = (v: number) => Math.max(0, Math.min(1, v));

function windowMask(blur: number, grow: number) {
  const [w, h, gap, slope, x0, y0] = [62, 84, 7, 0.38, 40, 150];
  let d = "";
  for (let col = 0; col < 2; col++)
    for (let row = 0; row < 3; row++) {
      const left = x0 + col * (w + gap) - grow;
      const right = left + w + 2 * grow;
      const top = y0 + row * (h + gap) - grow;
      const bottom = top + h + 2 * grow;
      const [a, b] = [(left - x0) * slope, (right - x0) * slope];
      d += `M${left} ${top + a}L${right} ${top + b}L${right} ${bottom + b}L${left} ${bottom + a}Z`;
    }
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='460' height='720' viewBox='-120 0 460 720'><filter id='b' x='-60%' y='-60%' width='220%' height='220%'><feGaussianBlur stdDeviation='${blur}'/></filter><path d='${d}' fill='white' filter='url(#b)'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
const WINDOW = windowMask(2.2, 0);
const SPILL = windowMask(34, 12);

const SUNRISE = 6.5;
const SUNSET = 19.5;

function wallAt(light: Light) {
  const hour = "hour" in light ? light.hour : 8.4;
  const day = clamp((hour - SUNRISE) / (SUNSET - SUNRISE));
  const low = (Math.abs(day - 0.5) * 2) ** 2; // 1 when the sun is near the horizon
  const night = clamp(Math.max(SUNRISE - hour, hour - SUNSET) / 1.2);
  const power = clamp(Math.min(hour - SUNRISE, SUNSET - hour) / 0.8);
  const [x, y] =
    "through" in light
      ? [-18 + light.through * 134, -86 + light.through * 26]
      : [-34 + day * 196, -78 + day * day * 230];
  const tint =
    day > 0.5
      ? `sepia(${low * 0.3}) saturate(${1 + low * 0.45}) hue-rotate(${low * -16}deg) brightness(${1.02 - low * 0.06})`
      : `sepia(${low * 0.08}) brightness(${1.02 - low * 0.03})`;
  return {
    late: night > 0.45,
    style: {
      "--window": WINDOW,
      "--spill": SPILL,
      "--x": x,
      "--y": y,
      "--tint": tint,
      "--power": power,
      "--ambient": 0.95 - low * 0.08 - night * 0.3,
      "--night": night * 0.5 + low * power * 0.05,
    } as CSSProperties,
  };
}

/** Every screen is this wall with words on it. */
export function Screen({ light, children }: { light: Light; children?: ReactNode }) {
  const { late, style } = wallAt(light);
  return (
    <div className={`screen ${late ? "late" : ""}`}>
      <div className="wall absolute inset-0 -z-10" style={style} aria-hidden="true">
        <i className="shade" />
        <i className="glow" />
        <i className="sun" />
        <i className="dusk" />
      </div>
      {children}
    </div>
  );
}
