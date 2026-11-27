type RGB = [number, number, number];

// Reversed RdYlBu: blue = cooler, red = hotter.
const HEAT: RGB[] = [
  [49, 54, 149], [69, 117, 180], [116, 173, 209], [171, 217, 233], [224, 243, 248],
  [255, 255, 191], [254, 224, 144], [253, 174, 97], [244, 109, 67], [215, 48, 39], [165, 0, 38],
];
// Diverging change scale: blue = cooled, white = no change, red = warmed.
const CHANGE: RGB[] = [[33, 102, 172], [103, 169, 207], [209, 229, 240], [247, 247, 247], [253, 219, 199], [239, 138, 98], [178, 24, 43]];
// Sequential greens for planting priority.
const PRIORITY: RGB[] = [[247, 252, 245], [199, 233, 192], [116, 196, 118], [35, 139, 69], [0, 68, 27]];

function ramp(stops: RGB[], t: number): RGB {
  const x = Math.min(1, Math.max(0, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  const f = x - i;
  const a = stops[i], b = stops[i + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

export function heatColor(v: number, lo: number, hi: number): RGB {
  return ramp(HEAT, (v - lo) / (hi - lo));
}

export function changeColor(d: number, range = 1.5): RGB {
  return ramp(CHANGE, (d + range) / (2 * range));
}

export function priorityColor(p: number): RGB {
  return ramp(PRIORITY, p);
}

export function cssGradient(kind: "heat" | "change" | "priority"): string {
  const stops = kind === "heat" ? HEAT : kind === "change" ? CHANGE : PRIORITY;
  return `linear-gradient(to right, ${stops.map((c) => `rgb(${c.join(",")})`).join(", ")})`;
}
