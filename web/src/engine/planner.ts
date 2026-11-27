import type { Feature, FeatureCollection } from "geojson";
import { Engine, LngLat, TREE_CANOPY_M2 } from "./engine";
import { cellCenter, cellPoint } from "./grid";
import { slope } from "./model";

/**
 * Tree-planting recommender.
 *
 * For every 30 m cell it estimates:
 *   capacity  - how many trees physically fit (open/bare ground, grass, parking, plazas, wide-road verges;
 *               never on roofs or water; halved in heritage zones)
 *   exposure  - who would feel the cooling: residents (WorldPop), people walking/shopping/waiting
 *               (footpaths, shops, markets, bus stops), and schools/clinics within 75 m
 *   benefit   - the model's cooling from one more tree there, summed over every cell it cools
 *               (the cell itself and its 100/300/600 m neighbourhood), weighted by how hot and how
 *               exposed each of those cells is
 * Planting N trees = filling the highest-benefit cells first, up to their capacity.
 */

/** Schools/clinics this close to a tree site count as "near" (dense core: keep it tight). */
export const VULNERABLE_RADIUS_M = 75;

/**
 * Planner assumptions, in one place so experiments can vary them (the app uses these defaults).
 *   vulnerableRadiusM  schools/clinics this close to a cell count as "near"
 *   heritageCapacity   share of the normal planting room allowed in heritage zones
 *   exposureFloor      value of cooling where nobody is counted (keeps empty hot ground from scoring zero)
 */
export const PLANNER = { vulnerableRadiusM: VULNERABLE_RADIUS_M, heritageCapacity: 0.5, exposureFloor: 0.15 };

export type Focus = "balanced" | "residents" | "walkers" | "vulnerable";

export const FOCUS: Record<Focus, { label: string; w: [number, number, number] }> = {
  balanced: { label: "Balanced", w: [0.4, 0.35, 0.25] },
  residents: { label: "Residents", w: [1, 0, 0] },
  walkers: { label: "Pedestrians", w: [0, 1, 0] },
  vulnerable: { label: "Schools & clinics", w: [0, 0, 1] },
};

export type Scores = {
  capacity: Int32Array;
  exposure: Float32Array;
  benefit: Float32Array; // weighted deg C cooling per tree (higher = better)
  priority: Float32Array; // benefit scaled 0..1 (0 where nothing fits)
  vulnerableNear: Float32Array;
};

export type Site = {
  cells: number[];
  trees: number;
  center: LngLat;
  heat: number;
  residents: number;
  vulnerableNear: number;
  walkers: number;
};

export type Plan = {
  alloc: Map<number, number>;
  trees: number;
  sites: Site[];
  plantedHeat: number;
  areaHeat: number;
  shareNearVulnerable: number;
  areaShareNearVulnerable: number;
  residentsInCells: number;
};

const safe = (v: number | undefined) => (v !== undefined && Number.isFinite(v) ? v : 0);

function percentile(a: ArrayLike<number>, p: number): number {
  const v = Array.from(a).filter(Number.isFinite).sort((x, y) => x - y);
  return v.length ? v[Math.min(v.length - 1, Math.round((p / 100) * (v.length - 1)))] : 0;
}

/** Sum of `src` over a disk around every cell (in-grid cells only). */
function diskSum(engine: Engine, src: Float32Array, offs: [number, number][]): Float32Array {
  const { rows, cols } = engine.g;
  const out = new Float32Array(engine.n);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      let s = 0;
      for (const [dy, dx] of offs) {
        const rr = r + dy, cc = c + dx;
        if (rr >= 0 && cc >= 0 && rr < rows && cc < cols) s += src[rr * cols + cc];
      }
      out[r * cols + c] = s;
    }
  return out;
}

function offsetsFor(radiusCells: number): [number, number][] {
  const R = Math.ceil(radiusCells);
  const o: [number, number][] = [];
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) if (dx * dx + dy * dy <= radiusCells * radiusCells) o.push([dy, dx]);
  return o;
}

/** How heat is turned into a weight: "ramp" (app default) or degrees above the 75th percentile. */
export type HeatWeight = "ramp" | "p75";

export type ScoreOptions = {
  /** Temperatures to weight by (default: the unedited map). Thresholds always come from the unedited map. */
  temp?: Float32Array;
  heat?: HeatWeight;
};

/**
 * Value of 1 deg C of cooling in each cell: heat weight x (exposure floor + exposure).
 *   ramp: 0 at the 20th percentile of the unedited map, 1 at the 95th, capped at 1.5
 *   p75:  max(T - 75th percentile, 0) in deg C
 */
export function cellWeights(engine: Engine, focus: Focus, opts: ScoreOptions = {}) {
  const { L, n, g } = engine;
  const vulnRaw = new Float32Array(n);
  for (let i = 0; i < n; i++) vulnRaw[i] = safe(L.n_vulnerable?.[i]);
  const vulnerableNear = diskSum(engine, vulnRaw, offsetsFor(PLANNER.vulnerableRadiusM / g.cellM));
  const residents = new Float32Array(n), walkers = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    residents[i] = safe(L.pop?.[i]);
    walkers[i] = safe(L.ped_len_m?.[i]) / 30 + 2 * safe(L.n_shops?.[i]) + 10 * safe(L.n_transit?.[i]) + 20 * safe(L.retail_share?.[i]);
  }
  const norm = (a: Float32Array) => {
    const p = Math.max(percentile(a, 95), 1e-6);
    return a.map((v) => Math.min(1.5, v / p));
  };
  const [rN, wN, vN] = [norm(residents), norm(walkers), norm(vulnerableNear)];
  const [wr, ww, wv] = FOCUS[focus].w;
  const exposure = new Float32Array(n);
  for (let i = 0; i < n; i++) exposure[i] = wr * rN[i] + ww * wN[i] + wv * vN[i];

  // Weight of cooling at each cell: hotter + more exposed = more valuable.
  const temp = opts.temp ?? engine.displayBase;
  const base = engine.displayBase;
  const w = new Float32Array(n);
  if (opts.heat === "p75") {
    const p75 = percentile(base, 75);
    for (let i = 0; i < n; i++) w[i] = Math.max(0, safe(temp[i]) - p75) * (PLANNER.exposureFloor + exposure[i]);
  } else {
    const p20 = percentile(base, 20), p95 = percentile(base, 95);
    for (let i = 0; i < n; i++) {
      const h = Math.min(1.5, Math.max(0, (safe(temp[i]) - p20) / Math.max(p95 - p20, 1e-6)));
      w[i] = h * (PLANNER.exposureFloor + exposure[i]);
    }
  }
  return { w, exposure, vulnerableNear };
}

export function computeScores(engine: Engine, focus: Focus, opts: ScoreOptions = {}): Scores {
  const { L, n, g } = engine;
  const m = engine.model!;
  const cellA = g.cellM * g.cellM;

  // --- capacity (trees that fit)
  const capacity = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    if (safe(L.water_frac[i]) > 0.5) continue;
    const room = Math.max(0, 0.9 - safe(L.tree_frac[i]) - safe(L.bldg_cover[i]) - safe(L.water_frac[i])) * cellA;
    const paved = Math.max(0, safe(L.built_frac[i]) - safe(L.bldg_cover[i]) - safe(L.road_frac[i]));
    const open = (safe(L.bare_frac[i]) + 0.7 * safe(L.green_low_frac[i]) + 0.5 * safe(L.parking_share?.[i]) + 0.2 * paved) * cellA;
    const street = (safe(L.wide_road_len_m?.[i]) / 8) * 2 * 0.5 * TREE_CANOPY_M2;
    let cap = Math.floor(Math.min(room, open + street) / TREE_CANOPY_M2);
    if (safe(L.heritage?.[i]) > 0) cap = Math.floor(cap * PLANNER.heritageCapacity);
    capacity[i] = Math.max(0, cap);
  }

  // --- value of cooling in each cell (heat x exposure)
  const { w, exposure, vulnerableNear } = cellWeights(engine, focus, opts);

  // --- how one tree's canopy spreads into the neighbourhood features (in-grid disk means)
  const ones = new Float32Array(n).fill(1);
  const wOverCount: Record<number, Float32Array> = {};
  const S: Record<number, Float32Array> = {};
  for (const r of engine.radii) {
    const offs = engine.disks[r];
    const count = diskSum(engine, ones, offs);
    wOverCount[r] = w.map((v, i) => v / count[i]);
    S[r] = diskSum(engine, wOverCount[r], offs);
  }
  const delta = TREE_CANOPY_M2 / cellA;
  const effect = (base: string, i: number) => {
    let e = slope(m, base) * w[i];
    for (const r of engine.radii) e += slope(m, `${base}_r${r}`) * S[r][i];
    return e;
  };

  const benefit = new Float32Array(n);
  let maxB = 1e-9;
  for (let i = 0; i < n; i++) {
    if (!capacity[i]) continue;
    // What the canopy replaces (same order as Engine.addTrees): bare ground, then paving, then grass.
    const paved = safe(L.built_frac[i]) - safe(L.bldg_cover[i]);
    const replaced = safe(L.bare_frac[i]) >= delta ? "bare_frac" : paved >= delta ? "built_frac" : "green_low_frac";
    const d = delta * (effect("tree_frac", i) - effect(replaced, i));
    benefit[i] = Math.max(0, -d);
    maxB = Math.max(maxB, benefit[i]);
  }
  const priority = benefit.map((b) => b / maxB);
  return { capacity, exposure, benefit, priority, vulnerableNear };
}

export function makePlan(engine: Engine, s: Scores, nTrees: number): Plan {
  const { L, g, n } = engine;
  const order = Array.from({ length: n }, (_, i) => i).filter((i) => s.capacity[i] > 0 && s.benefit[i] > 0).sort((a, b) => s.benefit[b] - s.benefit[a]);
  const alloc = new Map<number, number>();
  let left = nTrees;
  for (const i of order) {
    if (left <= 0) break;
    const k = Math.min(left, s.capacity[i]);
    alloc.set(i, k);
    left -= k;
  }

  // Group planted cells into sites (~150 m apart) for a readable list.
  const sites: Site[] = [];
  const seedR = Math.round(150 / g.cellM);
  for (const [i, k] of alloc) {
    const r = Math.floor(i / g.cols), c = i % g.cols;
    let site = sites.find((st) => {
      const j = st.cells[0];
      return Math.max(Math.abs(Math.floor(j / g.cols) - r), Math.abs((j % g.cols) - c)) <= seedR;
    });
    if (!site) {
      site = { cells: [], trees: 0, center: cellCenter(g, i), heat: 0, residents: 0, vulnerableNear: 0, walkers: 0 };
      sites.push(site);
    }
    site.cells.push(i);
    site.heat += k * safe(engine.displayBase[i]);
    site.trees += k;
    site.residents += safe(L.pop?.[i]);
    site.vulnerableNear = Math.max(site.vulnerableNear, s.vulnerableNear[i]);
    site.walkers += safe(L.n_shops?.[i]) + safe(L.n_transit?.[i]);
  }
  for (const st of sites) st.heat /= Math.max(1, st.trees);

  let heatSum = 0, nearV = 0, residentsIn = 0;
  for (const [i, k] of alloc) {
    heatSum += k * safe(engine.displayBase[i]);
    if (s.vulnerableNear[i] > 0) nearV += k;
    residentsIn += safe(L.pop?.[i]);
  }
  const planted = nTrees - left;
  let areaHeat = 0, areaN = 0, areaNear = 0;
  for (let i = 0; i < n; i++) {
    if (Number.isFinite(engine.displayBase[i])) { areaHeat += engine.displayBase[i]; areaN++; }
    if (s.vulnerableNear[i] > 0) areaNear++;
  }
  return {
    alloc,
    trees: planted,
    sites,
    plantedHeat: planted ? heatSum / planted : NaN,
    areaHeat: areaHeat / Math.max(1, areaN),
    shareNearVulnerable: planted ? nearV / planted : 0,
    areaShareNearVulnerable: areaNear / n,
    residentsInCells: residentsIn,
  };
}

/** Concrete tree positions for a plan (lattice points not on buildings), one undo step. */
export function planSpots(engine: Engine, plan: Plan): LngLat[] {
  const spots: LngLat[] = [];
  const S = 7;
  // Visit lattice points in a spread-out order so a few trees don't bunch in one corner.
  const order: [number, number][] = [];
  for (let a = 0; a < S; a++) for (let b = 0; b < S; b++) order.push([a, b]);
  order.sort((p, q) => ((p[0] * 3 + p[1] * 5) % S) - ((q[0] * 3 + q[1] * 5) % S) || p[0] - q[0]);
  for (const [i, k] of plan.alloc) {
    let placed = 0;
    for (const [a, b] of order) {
      if (placed >= k) break;
      const p = cellPoint(engine.g, i, (a + 0.5) / S, (b + 0.5) / S);
      if (!engine.onBuilding(p)) { spots.push(p); placed++; }
    }
  }
  return spots;
}

export function planGeoJSON(engine: Engine, plan: Plan, s: Scores): FeatureCollection {
  const features: Feature[] = [];
  for (const [i, k] of plan.alloc) {
    features.push({
      type: "Feature",
      properties: {
        trees: k,
        priority: Math.round(s.priority[i] * 1000) / 1000,
        summer_surface_temp_c: Math.round(safe(engine.displayBase[i]) * 10) / 10,
        residents_in_cell: Math.round(safe(engine.L.pop?.[i])),
        schools_clinics_within_75m: s.vulnerableNear[i],
      },
      geometry: { type: "Point", coordinates: cellCenter(engine.g, i) },
    });
  }
  return { type: "FeatureCollection", features };
}
