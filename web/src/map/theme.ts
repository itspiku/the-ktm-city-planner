import type { Map as MLMap } from "maplibre-gl";

export type Theme = "dark" | "light";

/**
 * Map look per theme. The basemap is re-coloured in place (no style reload), so all our own
 * layers, the terrain and the user's edits stay exactly as they are when switching.
 */
type Palette = {
  background: string;
  water: string;
  waterLine: string;
  green: string;
  land: string;
  road: string;
  roadMajor: string;
  boundary: string;
  text: string;
  textHalo: string;
  // our layers
  roads: string;
  greenFill: string;
  waterFill: string;
  riverLine: string;
  heritage: string;
  bbox: string;
  buildingRamp: [number, string][];
  heatOpacity: number;
  hillshade: { shadow: string; highlight: string; accent: string; exaggeration: number };
  sky: Record<string, unknown>;
  light: { color: string; intensity: number };
};

export const PALETTES: Record<Theme, Palette> = {
  dark: {
    background: "#0b0f14",
    water: "#0b2638",
    waterLine: "#123a52",
    green: "#0f1d17",
    land: "#10151b",
    road: "#232a33",
    roadMajor: "#2f3843",
    boundary: "#3b4350",
    text: "#8b96a3",
    textHalo: "#0b0f14",
    roads: "#3a4350",
    greenFill: "#1f5a35",
    waterFill: "#1d5f8f",
    riverLine: "#2b7bbf",
    heritage: "#c297ff",
    bbox: "#ff5a5f",
    buildingRamp: [[3, "#2b323b"], [9, "#353d47"], [18, "#434c58"], [30, "#56606d"]],
    heatOpacity: 0.72,
    hillshade: { shadow: "#000000", highlight: "#4a5562", accent: "#1b222b", exaggeration: 0.55 },
    // Night-blue sky with a warm, smoggy glow at the horizon: the valley "heat bubble".
    sky: {
      "sky-color": "#0a1424",
      "horizon-color": "#5a3a2a",
      "fog-color": "#151b24",
      "sky-horizon-blend": 0.55,
      "horizon-fog-blend": 0.6,
      "fog-ground-blend": 0.82,
    },
    light: { color: "#ffd2a1", intensity: 0.42 },
  },
  light: {
    background: "",
    water: "",
    waterLine: "",
    green: "",
    land: "",
    road: "",
    roadMajor: "",
    boundary: "",
    text: "",
    textHalo: "",
    roads: "#8d8d8d",
    greenFill: "#7fbf7b",
    waterFill: "#6baed6",
    riverLine: "#4292c6",
    heritage: "#984ea3",
    bbox: "#e41a1c",
    buildingRamp: [[3, "#e8dcc8"], [9, "#d9c3a0"], [18, "#b9976b"], [30, "#8c6a43"]],
    heatOpacity: 0.62,
    hillshade: { shadow: "#4b4b4b", highlight: "#ffffff", accent: "#7d7d7d", exaggeration: 0.4 },
    // Hazy pre-monsoon sky: pale blue overhead, dusty warm haze at the horizon.
    sky: {
      "sky-color": "#8fbfe6",
      "horizon-color": "#efe2cf",
      "fog-color": "#ebe5dc",
      "sky-horizon-blend": 0.65,
      "horizon-fog-blend": 0.7,
      "fog-ground-blend": 0.88,
    },
    light: { color: "#fff4e0", intensity: 0.5 },
  },
};

/** Sun position for ~10:30 am in pre-monsoon Kathmandu (Landsat's pass): from the ESE, ~55 deg high. */
export const SUN = { azimuth: 110, polar: 35 };

type Saved = { id: string; prop: string; value: unknown };
const saved = new WeakMap<MLMap, Saved[]>();

/** Remember the basemap's original colours once, so the light theme can restore them exactly. */
export function captureBasemap(map: MLMap, basemapLayerIds: string[]) {
  const out: Saved[] = [];
  for (const id of basemapLayerIds) {
    const layer = map.getLayer(id);
    if (!layer) continue;
    for (const prop of propsFor(layer.type)) out.push({ id, prop, value: map.getPaintProperty(id, prop) });
  }
  saved.set(map, out);
}

function propsFor(type: string): string[] {
  switch (type) {
    case "background": return ["background-color"];
    case "fill": return ["fill-color", "fill-outline-color", "fill-opacity"];
    case "line": return ["line-color"];
    case "symbol": return ["text-color", "text-halo-color", "icon-opacity", "text-opacity"];
    default: return [];
  }
}

function classify(sourceLayer: string | undefined, id: string): "water" | "green" | "road" | "roadMajor" | "boundary" | "land" {
  const s = sourceLayer ?? "";
  if (s === "water" || s === "waterway" || /water|river|lake/.test(id)) return "water";
  if (s === "park" || /park|wood|grass|forest|landcover|scrub|cemetery|pitch/.test(id)) return "green";
  if (s === "transportation" || /road|highway|street|path|rail|bridge|tunnel|aeroway/.test(id)) {
    return /major|primary|trunk|motorway|secondary/.test(id) ? "roadMajor" : "road";
  }
  if (s === "boundary" || /boundary|admin/.test(id)) return "boundary";
  return "land";
}

export function applyBasemapTheme(map: MLMap, basemapLayerIds: string[], theme: Theme) {
  if (theme === "light") {
    for (const s of saved.get(map) ?? []) {
      if (map.getLayer(s.id)) map.setPaintProperty(s.id, s.prop, s.value as never);
    }
    return;
  }
  const p = PALETTES.dark;
  for (const id of basemapLayerIds) {
    const layer = map.getLayer(id);
    if (!layer) continue;
    const kind = classify((layer as { sourceLayer?: string }).sourceLayer, id);
    const set = (prop: string, v: unknown) => map.setPaintProperty(id, prop, v as never);
    if (layer.type === "background") set("background-color", p.background);
    else if (layer.type === "fill") {
      const c = kind === "water" ? p.water : kind === "green" ? p.green : p.land;
      set("fill-color", c);
      set("fill-outline-color", c);
    } else if (layer.type === "line") {
      set("line-color", kind === "water" ? p.waterLine : kind === "roadMajor" ? p.roadMajor : kind === "boundary" ? p.boundary : p.road);
    } else if (layer.type === "symbol") {
      // Road-number shields are light badges that turn into grey boxes on a dark map: hide them.
      if (/shield|road_number|ref/.test(id)) {
        set("icon-opacity", 0);
        set("text-opacity", 0);
        continue;
      }
      set("text-color", p.text);
      set("text-halo-color", p.textHalo);
      set("icon-opacity", 0.35);
    }
  }
}

/** Colours of our own layers, sky, sunlight and hill shading for a theme. */
export function applyOverlayTheme(map: MLMap, theme: Theme) {
  const p = PALETTES[theme];
  const set = (id: string, prop: string, v: unknown) => {
    if (map.getLayer(id)) map.setPaintProperty(id, prop, v as never);
  };
  set("roads-line", "line-color", p.roads);
  set("green-fill", "fill-color", p.greenFill);
  set("water-fill", "fill-color", p.waterFill);
  set("water-line", "line-color", p.riverLine);
  set("heritage-line", "line-color", p.heritage);
  set("heritage-fill", "fill-color", p.heritage);
  set("bbox-outline", "line-color", p.bbox);
  set("hillshade", "hillshade-shadow-color", p.hillshade.shadow);
  set("hillshade", "hillshade-highlight-color", p.hillshade.highlight);
  set("hillshade", "hillshade-accent-color", p.hillshade.accent);
  set("hillshade", "hillshade-exaggeration", p.hillshade.exaggeration);
  map.setSky(p.sky as never);
  map.setLight({ anchor: "map", position: [1.2, SUN.azimuth, SUN.polar], color: p.light.color, intensity: p.light.intensity });
}

export function buildingRamp(theme: Theme): unknown[] {
  return ["interpolate", ["linear"], ["get", "height_m"], ...PALETTES[theme].buildingRamp.flat()];
}
