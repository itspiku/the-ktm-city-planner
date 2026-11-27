/**
 * Research experiments E3-E6, run on the app's own engine so the paper's numbers match the app.
 *
 *   E3  Intervention simulation: cooling from ~12 street trees, a pocket park or cool roofs at sampled
 *       eligible sites, under each tree-effect option.
 *   E4  Allocation strategies with the same tree budget (100 ... 5,000): random, temperature-first,
 *       heat x exposure ranking (no model), model-based static ranking (the app), model-based iterative.
 *   E5  Stability: how much the recommended sites change with the tree effect, the planning focus, the heat
 *       weighting and the heat map itself (Jaccard overlap of cells and of 150/300 m blocks, Spearman rank
 *       correlation), and whether the ranking of strategies holds.
 *   E6  Whether the ranking of strategies still holds when plans are made with alternative heat maps.
 *
 * All cooling numbers are MODELLED changes in summer surface temperature (Landsat LST), not measurements.
 *
 * Run (from web/):  npm run experiments
 * Out:              research/results/e3_*, e4_*, e5_*, e6_*, maps/*.csv
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { FeatureCollection } from "geojson";
import { Engine, LngLat, PARK_TARGET, Snapshot } from "../src/engine/engine";
import { cellCenter, cellPoint, cellPolygon, loadGrid, toCell } from "../src/engine/grid";
import { loadModel, setTreeEffect } from "../src/engine/model";
import { FOCUS, Focus, HeatWeight, Plan, cellWeights, computeScores, makePlan, planSpots } from "../src/engine/planner";

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA = resolve(HERE, "../public/data");
const OUT = resolve(HERE, "../../research/results");
mkdirSync(resolve(OUT, "maps"), { recursive: true });

// The engine's loaders use fetch(); serve the app's data files from disk.
globalThis.fetch = (async (url: string | URL) =>
  new Response(readFileSync(resolve(DATA, basename(String(url)))))) as typeof fetch;

// ------------------------------------------------------------------------------------------ settings
const BUDGETS = [100, 500, 1000, 2500, 5000];
const RANDOM_SEEDS = 10;
const E3_SAMPLES = 150;
const TREE_OPTIONS = ["model", "consensus", "observed"] as const;
type TreeOption = (typeof TREE_OPTIONS)[number];
/** heatMap: weight by an alternative LST composite (from pipeline/09_season_check.py) instead of the main one. */
type Setting = { tree: TreeOption; focus: Focus; heat: HeatWeight; heatMap?: string };
const DEFAULT: Setting = { tree: "consensus", focus: "balanced", heat: "ramp" };
const STRATEGIES = ["random", "temperature_first", "heat_x_exposure", "model_static", "model_iterative"] as const;
type Strategy = (typeof STRATEGIES)[number];

// --------------------------------------------------------------------------------------------- setup
const t0 = Date.now();
const log = (s: string) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(4)} s] ${s}`);
const grid = (await loadGrid("grid.json"))!;
const model = (await loadModel("model.json"))!;
const buildings = JSON.parse(readFileSync(resolve(DATA, "buildings.geojson"), "utf8")) as FeatureCollection;
const engine = new Engine(grid, model, buildings);
const CP: Snapshot = engine.checkpoint();
const { n, g, L } = engine;
log(`engine ready: ${g.rows} x ${g.cols} cells, ${buildings.features.length} buildings`);

let currentTree: TreeOption | null = null;
function useTreeEffect(opt: TreeOption) {
  engine.restore(CP);
  if (currentTree !== opt) {
    if (!setTreeEffect(model, opt)) throw new Error(`unknown tree option ${opt}`);
    engine.rebaseline();
    currentTree = opt;
  }
}
useTreeEffect(DEFAULT.tree);

// Weights for evaluating plans: fixed at the unedited map, identical for every strategy.
const FOCI = Object.keys(FOCUS) as Focus[];
const W: Record<string, Float32Array> = {};
for (const f of FOCI) W[`${f}_ramp`] = cellWeights(engine, f).w;
W.balanced_p75 = cellWeights(engine, "balanced", { heat: "p75" }).w;
const vulnNear = cellWeights(engine, "balanced").vulnerableNear;
const pop = Float32Array.from(L.pop ?? new Float32Array(n), (v) => (Number.isFinite(v) ? v : 0));
const T0 = engine.displayBase.slice();

// Alternative heat maps, rescaled to the main map's mean and spread so the same percentile thresholds apply.
const ALT: Record<string, Float32Array> = {};
const altPath = resolve(OUT, "maps/lst_alternatives.json");
if (existsSync(altPath)) {
  // (mean/sd helpers are defined further down, so compute inline here)
  const stats = (a: ArrayLike<number>) => {
    const v = Array.from(a).filter(Number.isFinite);
    const m = v.reduce((s, x) => s + x, 0) / v.length;
    return [m, Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / v.length)];
  };
  const [m0, s0] = stats(T0);
  for (const [k, arr] of Object.entries(JSON.parse(readFileSync(altPath, "utf8")) as Record<string, (number | null)[]>)) {
    const a = Float32Array.from(arr, (v) => (v === null ? NaN : v));
    const [m1, s1] = stats(a);
    ALT[k] = a.map((v) => m0 + ((v - m1) / s1) * s0);
  }
}
const scoreOpts = (set: Setting) => ({ heat: set.heat, temp: set.heatMap ? ALT[set.heatMap] : undefined });

// ------------------------------------------------------------------------------------------- helpers
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle<T>(a: T[], seed: number): T[] {
  const r = rng(seed), b = a.slice();
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}
const round = (v: number, d = 4) => Math.round(v * 10 ** d) / 10 ** d;
const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
const sd = (a: number[]) => Math.sqrt(mean(a.map((v) => (v - mean(a)) ** 2)));
const quantile = (a: number[], q: number) => {
  const s = a.slice().sort((x, y) => x - y);
  return s.length ? s[Math.min(s.length - 1, Math.round(q * (s.length - 1)))] : NaN;
};
function jaccard(a: Set<number>, b: Set<number>) {
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  const uni = a.size + b.size - inter;
  return uni ? inter / uni : 1;
}
function ranks(v: number[]) {
  const idx = v.map((x, i) => [x, i] as const).sort((p, q) => p[0] - q[0]);
  const r = new Array<number>(v.length);
  for (let k = 0; k < idx.length; ) {
    let j = k;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[k][0]) j++;
    for (let m = k; m <= j; m++) r[idx[m][1]] = (k + j) / 2;
    k = j + 1;
  }
  return r;
}
function spearman(a: number[], b: number[]) {
  const ra = ranks(a), rb = ranks(b), ma = mean(ra), mb = mean(rb);
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < ra.length; i++) {
    num += (ra[i] - ma) * (rb[i] - mb);
    da += (ra[i] - ma) ** 2;
    db += (rb[i] - mb) ** 2;
  }
  return num / Math.sqrt(da * db);
}
function writeCsv(name: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  const cols = Object.keys(rows[0]);
  const body = rows.map((r) => cols.map((c) => String(r[c] ?? "")).join(","));
  writeFileSync(resolve(OUT, name), [cols.join(","), ...body].join("\n") + "\n");
}
const writeJson = (name: string, obj: unknown) => writeFileSync(resolve(OUT, name), JSON.stringify(obj, null, 1));

/** Cooling in each cell (positive = cooler) relative to the unedited map. */
function cooling(): Float64Array {
  const d = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const v = engine.displayBase[i] - engine.display[i];
    d[i] = Number.isFinite(v) ? v : 0;
  }
  return d;
}
/** Trees actually planted per cell (from the engine's tree list). */
function plantedPerCell(): Map<number, number> {
  const m = new Map<number, number>();
  for (const [lon, lat] of engine.trees) {
    const i = toCell(g, lon, lat);
    if (i >= 0) m.set(i, (m.get(i) ?? 0) + 1);
  }
  return m;
}
const weighted = (w: Float32Array, d: Float64Array) => {
  let s = 0;
  for (let i = 0; i < n; i++) s += w[i] * d[i];
  return s;
};

/** Plan metrics, all from the same modelled cooling field. */
function evaluate() {
  const d = cooling();
  const alloc = plantedPerCell();
  let trees = 0, heat = 0, nearV = 0;
  const blocks = new Set<number>();
  for (const [i, k] of alloc) {
    trees += k;
    heat += k * T0[i];
    if (vulnNear[i] > 0) nearV += k;
    blocks.add(Math.floor(Math.floor(i / g.cols) / 10) * 1000 + Math.floor((i % g.cols) / 10));
  }
  let resDeg = 0, res005 = 0, res01 = 0, area = 0, maxC = 0;
  for (let i = 0; i < n; i++) {
    resDeg += pop[i] * d[i];
    if (d[i] >= 0.05) res005 += pop[i];
    if (d[i] >= 0.1) res01 += pop[i];
    area += d[i];
    maxC = Math.max(maxC, d[i]);
  }
  const J = weighted(W.balanced_ramp, d);
  return {
    trees_planted: trees,
    cells_planted: alloc.size,
    blocks_300m_with_trees: blocks.size,
    objective_balanced: round(J, 3),
    objective_per_100_trees: round((J / Math.max(1, trees)) * 100, 4),
    objective_balanced_p75: round(weighted(W.balanced_p75, d), 3),
    objective_residents: round(weighted(W.residents_ramp, d), 3),
    objective_walkers: round(weighted(W.walkers_ramp, d), 3),
    objective_vulnerable: round(weighted(W.vulnerable_ramp, d), 3),
    resident_degC: round(resDeg, 2),
    residents_cooled_ge_0_05C: Math.round(res005),
    residents_cooled_ge_0_1C: Math.round(res01),
    area_mean_cooling_C: round(area / n, 5),
    max_cooling_C: round(maxC, 3),
    planted_mean_temp_C: round(heat / Math.max(1, trees), 2),
    share_trees_near_school_clinic: round(nearV / Math.max(1, trees), 3),
  };
}

function plant(alloc: Map<number, number>): number {
  if (!alloc.size) return 0;
  return engine.addTrees(planSpots(engine, { alloc } as Plan)).planted;
}
function fill(order: number[], cap: Int32Array, budget: number) {
  const alloc = new Map<number, number>();
  let left = budget;
  for (const i of order) {
    if (left <= 0) break;
    const k = Math.min(left, cap[i]);
    if (k > 0) { alloc.set(i, k); left -= k; }
  }
  return alloc;
}

/** Run one strategy from the unedited state; leaves the plan applied to the engine. */
function runStrategy(s: Strategy, budget: number, set: Setting, seed = 1, chunk?: number) {
  useTreeEffect(set.tree);
  const opts = scoreOpts(set);
  const sc = computeScores(engine, set.focus, opts);
  const feasible = [...Array(n).keys()].filter((i) => sc.capacity[i] > 0);
  const w = cellWeights(engine, set.focus, opts).w;
  const T = set.heatMap ? ALT[set.heatMap] : T0; // "hottest" according to the heat map in use
  let iterations = 1;
  if (s === "random") plant(fill(shuffle(feasible, seed), sc.capacity, budget));
  else if (s === "temperature_first") plant(fill(feasible.slice().sort((a, b) => T[b] - T[a]), sc.capacity, budget));
  else if (s === "heat_x_exposure") plant(fill(feasible.slice().sort((a, b) => w[b] - w[a]), sc.capacity, budget));
  else if (s === "model_static") plant(makePlan(engine, sc, budget).alloc);
  else {
    // Re-score after every chunk: weights use the *current* (cooled) map, capacity and land cover are updated.
    const step = chunk ?? Math.max(10, Math.round(budget / 20));
    let planted = 0;
    iterations = 0;
    while (planted < budget) {
      const s2 = computeScores(engine, set.focus, { ...opts, temp: engine.display });
      const got = plant(makePlan(engine, s2, Math.min(step, budget - planted)).alloc);
      iterations++;
      if (!got) break;
      planted += got;
    }
  }
  return { iterations, ...evaluate() };
}

// ================================================================================== E3 interventions
log("E3: intervention simulation");
function neighbours(cell: number, radius: number) {
  const r = Math.floor(cell / g.cols), c = cell % g.cols, out: number[] = [];
  for (let dr = -radius; dr <= radius; dr++)
    for (let dc = -radius; dc <= radius; dc++) {
      const rr = r + dr, cc = c + dc;
      if (rr >= 0 && cc >= 0 && rr < g.rows && cc < g.cols) out.push(rr * g.cols + cc);
    }
  return out;
}
function treeSpots(cell: number, max: number): LngLat[] {
  const out: LngLat[] = [];
  for (let a = 0; a < 6 && out.length < max; a++)
    for (let b = 0; b < 6 && out.length < max; b++) {
      const p = cellPoint(g, cell, (a + 0.5) / 6, (b + 0.5) / 6);
      if (!engine.onBuilding(p)) out.push(p);
    }
  return out;
}
const heritage = (i: number) => (L.heritage?.[i] ?? 0) > 0;
const cap0 = computeScores(engine, "balanced").capacity;
const eligible = {
  trees: [...Array(n).keys()].filter((i) => cap0[i] >= 12 && !heritage(i)),
  park: [...Array(n).keys()].filter((i) => !heritage(i) && L.water_frac[i] < 0.4 &&
    ((L.open_space?.[i] ?? 0) > 0 || L.bare_frac[i] > 0.25 || (L.built_frac[i] - L.bldg_cover[i] > 0.5 && L.bldg_cover[i] < 0.15))),
  roofs: [...Array(n).keys()].filter((i) => !heritage(i) && engine.buildingIdsInCells(neighbours(i, 1)).length > 0),
};
type Kind = keyof typeof eligible;
const samples = Object.fromEntries(
  (Object.keys(eligible) as Kind[]).map((k, j) => [k, shuffle(eligible[k], 100 + j).slice(0, E3_SAMPLES)]),
) as Record<Kind, number[]>;

const e3Rows: Record<string, unknown>[] = [];
for (const opt of TREE_OPTIONS) {
  useTreeEffect(opt);
  for (const kind of Object.keys(samples) as Kind[]) {
    if (kind === "roofs" && opt !== DEFAULT.tree) continue; // roofs use a fixed rule, not the tree effect
    for (const cell of samples[kind]) {
      const roofBefore = L.roof_cool_share.slice();
      let footprint = 0;
      if (kind === "trees") footprint = engine.addTrees(treeSpots(cell, 12)).planted * 30;
      else if (kind === "park") {
        const poly = cellPolygon(g, cell);
        engine.applyPolygon(poly, PARK_TARGET, { kind: "park", polygon: poly }, true);
        footprint = g.cellM * g.cellM;
      } else {
        engine.coolRoof(engine.buildingIdsInCells(neighbours(cell, 1)));
        for (let i = 0; i < n; i++) footprint += Math.max(0, L.roof_cool_share[i] - roofBefore[i]) * g.cellM * g.cellM;
      }
      const d = cooling();
      const area = neighbours(cell, 3);
      const integ = d.reduce((s, v) => s + v, 0) * g.cellM * g.cellM; // deg C x m2
      e3Rows.push({
        tree_effect: kind === "roofs" ? "n/a (fixed rule)" : opt,
        kind,
        cell,
        lon: round(cellCenter(g, cell)[0], 6),
        lat: round(cellCenter(g, cell)[1], 6),
        base_temp_C: round(T0[cell], 2),
        footprint_m2: Math.round(footprint),
        cooling_in_cell_C: round(d[cell], 4),
        cooling_210m_area_mean_C: round(mean(area.map((i) => d[i])), 4),
        cooling_integrated_degC_ha: round(integ / 1e4, 4),
        cooling_integrated_per_100m2_footprint: footprint ? round(integ / 1e4 / (footprint / 100), 5) : "",
        objective_balanced: round(weighted(W.balanced_ramp, d), 4),
      });
      engine.restore(CP);
    }
  }
  log(`  E3 done for tree effect "${opt}"`);
}
writeCsv("e3_samples.csv", e3Rows);
const e3Summary = [] as Record<string, unknown>[];
for (const key of [...new Set(e3Rows.map((r) => `${r.kind}|${r.tree_effect}`))]) {
  const rows = e3Rows.filter((r) => `${r.kind}|${r.tree_effect}` === key);
  const col = (c: string) => rows.map((r) => Number(r[c])).filter(Number.isFinite);
  const stat = (c: string) => ({ median: round(quantile(col(c), 0.5), 4), p25: round(quantile(col(c), 0.25), 4), p75: round(quantile(col(c), 0.75), 4) });
  e3Summary.push({
    kind: rows[0].kind, tree_effect: rows[0].tree_effect, n: rows.length,
    eligible_cells: eligible[rows[0].kind as Kind].length,
    footprint_m2: stat("footprint_m2"),
    cooling_in_cell_C: stat("cooling_in_cell_C"),
    cooling_210m_area_mean_C: stat("cooling_210m_area_mean_C"),
    cooling_integrated_degC_ha: stat("cooling_integrated_degC_ha"),
    cooling_integrated_per_100m2_footprint: stat("cooling_integrated_per_100m2_footprint"),
  });
}
writeJson("e3_interventions.json", {
  note: "Modelled change in summer surface temperature. Trees and parks come from the heat model; cool roofs from a fixed literature-based rule (8 C surface drop per fully coated roof), so roofs are exploratory and not comparable on the same evidence footing.",
  samples_per_kind: E3_SAMPLES,
  eligibility: {
    trees: "room for >= 12 trees (planner capacity), not heritage",
    park: "open-ish cell (open space, >25% bare, or paved with <15% buildings), <40% water, not heritage; converts one 30 m cell",
    roofs: "any building in the 3 x 3 cell block, not heritage; coats every roof in that block",
  },
  summary: e3Summary,
});

// ================================================================================ E4 strategy comparison
log("E4: allocation strategies");
const e4Rows: Record<string, unknown>[] = [];
for (const budget of BUDGETS) {
  for (const s of STRATEGIES) {
    const seeds = s === "random" ? RANDOM_SEEDS : 1;
    for (let seed = 1; seed <= seeds; seed++) {
      const r = runStrategy(s, budget, DEFAULT, seed);
      e4Rows.push({ budget, strategy: s, seed, ...r });
      if (budget === 1000 && seed === 1 && (s === "model_static" || s === "temperature_first")) {
        const d = cooling(), alloc = plantedPerCell();
        writeCsv(`maps/plan_1000_${s}.csv`, [...Array(n).keys()].map((i) => ({
          cell: i, lon: round(cellCenter(g, i)[0], 6), lat: round(cellCenter(g, i)[1], 6),
          base_temp_C: round(T0[i], 2), trees: alloc.get(i) ?? 0, cooling_C: round(d[i], 4),
        })));
      }
    }
  }
  log(`  budget ${budget} done`);
}
// Chunk-size check for the iterative strategy.
for (const chunk of [10, 200]) e4Rows.push({ budget: 1000, strategy: `model_iterative_chunk${chunk}`, seed: 1, ...runStrategy("model_iterative", 1000, DEFAULT, 1, chunk) });
engine.restore(CP);
writeCsv("e4_strategies.csv", e4Rows);

const e4Summary: Record<string, unknown>[] = [];
for (const budget of BUDGETS) {
  const rows = e4Rows.filter((r) => r.budget === budget);
  const ref = Number(rows.find((r) => r.strategy === "temperature_first")!.objective_balanced);
  for (const s of new Set(rows.map((r) => String(r.strategy)))) {
    const rs = rows.filter((r) => r.strategy === s);
    const pick = (c: string) => rs.map((r) => Number(r[c]));
    e4Summary.push({
      budget, strategy: s, runs: rs.length,
      trees_planted: round(mean(pick("trees_planted")), 1),
      objective_balanced: round(mean(pick("objective_balanced")), 3),
      objective_sd: rs.length > 1 ? round(sd(pick("objective_balanced")), 3) : 0,
      vs_temperature_first: round(mean(pick("objective_balanced")) / ref, 3),
      objective_balanced_p75: round(mean(pick("objective_balanced_p75")), 3),
      resident_degC: round(mean(pick("resident_degC")), 2),
      residents_cooled_ge_0_05C: Math.round(mean(pick("residents_cooled_ge_0_05C"))),
      planted_mean_temp_C: round(mean(pick("planted_mean_temp_C")), 2),
      share_trees_near_school_clinic: round(mean(pick("share_trees_near_school_clinic")), 3),
      blocks_300m_with_trees: round(mean(pick("blocks_300m_with_trees")), 1),
      max_cooling_C: round(mean(pick("max_cooling_C")), 3),
    });
  }
}
writeJson("e4_strategies.json", {
  setting: DEFAULT,
  note: "Every strategy uses the same capacity limits (no roofs, water, heritage halved) and is scored with the same modelled cooling field. objective = sum over cells of weight x cooling, weight = heat ramp x (0.15 + balanced exposure). The model-based strategies optimise this objective, so objective_balanced_p75 and the resident metrics are reported as checks that do not share its exact form.",
  random_seeds: RANDOM_SEEDS,
  summary: e4Summary,
});
console.table(e4Summary.filter((r) => r.budget === 1000).map((r) => ({ strategy: r.strategy, trees: r.trees_planted, J: r.objective_balanced, vsTemp: r.vs_temperature_first, J_p75: r.objective_balanced_p75, resDeg: r.resident_degC, T: r.planted_mean_temp_C })));

// ================================================================================== E5 stability
log("E5: stability");
const variants: { id: string; set: Setting }[] = [
  { id: "default", set: DEFAULT },
  { id: "tree_model_only", set: { ...DEFAULT, tree: "model" } },
  { id: "tree_observed", set: { ...DEFAULT, tree: "observed" } },
  { id: "focus_residents", set: { ...DEFAULT, focus: "residents" } },
  { id: "focus_walkers", set: { ...DEFAULT, focus: "walkers" } },
  { id: "focus_vulnerable", set: { ...DEFAULT, focus: "vulnerable" } },
  { id: "heat_p75", set: { ...DEFAULT, heat: "p75" } },
  ...Object.keys(ALT).map((k) => ({ id: `heat_map_${k}`, set: { ...DEFAULT, heatMap: k } })),
];
const candidates = [...Array(n).keys()].filter((i) => cap0[i] > 0);
const topK = Math.round(candidates.length * 0.1);
const info: Record<string, { benefit: number[]; top: Set<number>; plan: Set<number>; metrics: ReturnType<typeof evaluate> }> = {};
for (const v of variants) {
  useTreeEffect(v.set.tree);
  const sc = computeScores(engine, v.set.focus, scoreOpts(v.set));
  const benefit = candidates.map((i) => sc.benefit[i]);
  const top = new Set(candidates.slice().sort((a, b) => sc.benefit[b] - sc.benefit[a]).slice(0, topK));
  const metrics = runStrategy("model_static", 1000, v.set);
  info[v.id] = { benefit, top, plan: new Set(plantedPerCell().keys()), metrics };
}
engine.restore(CP);
/** The same cells, coarsened to blocks of `cells` x `cells` (5 = 150 m, 10 = 300 m). */
const toBlocks = (s: Set<number>, cells: number) =>
  new Set([...s].map((i) => Math.floor(Math.floor(i / g.cols) / cells) * 1000 + Math.floor((i % g.cols) / cells)));
const stability = variants.map((v) => ({
  variant: v.id,
  ...v.set,
  jaccard_top10pct_vs_default: round(jaccard(info[v.id].top, info.default.top), 3),
  jaccard_1000_tree_plan_vs_default: round(jaccard(info[v.id].plan, info.default.plan), 3),
  jaccard_1000_tree_plan_150m_blocks: round(jaccard(toBlocks(info[v.id].plan, 5), toBlocks(info.default.plan, 5)), 3),
  jaccard_1000_tree_plan_300m_blocks: round(jaccard(toBlocks(info[v.id].plan, 10), toBlocks(info.default.plan, 10)), 3),
  spearman_benefit_vs_default: round(spearman(info[v.id].benefit, info.default.benefit), 3),
  planted_mean_temp_C: info[v.id].metrics.planted_mean_temp_C,
  share_trees_near_school_clinic: info[v.id].metrics.share_trees_near_school_clinic,
  residents_cooled_ge_0_05C: info[v.id].metrics.residents_cooled_ge_0_05C,
}));
console.table(stability.map((s) => ({
  variant: s.variant, top10: s.jaccard_top10pct_vs_default, plan: s.jaccard_1000_tree_plan_vs_default,
  plan150m: s.jaccard_1000_tree_plan_150m_blocks, plan300m: s.jaccard_1000_tree_plan_300m_blocks, rho: s.spearman_benefit_vs_default,
})));

// Focus cross-evaluation: a plan made for one focus, scored on every focus's objective (1,000 trees).
const objKey: Record<Focus, keyof ReturnType<typeof evaluate>> = {
  balanced: "objective_balanced", residents: "objective_residents", walkers: "objective_walkers", vulnerable: "objective_vulnerable",
};
const cross = FOCI.map((f) => {
  const m = f === "balanced" ? info.default.metrics : info[`focus_${f}`].metrics;
  return { plan_made_for: f, ...Object.fromEntries(FOCI.map((h) => [`scored_on_${h}`, m[objKey[h]]])) };
});
const heatCross = ["default", "heat_p75"].map((id) => ({
  plan_made_with: id === "default" ? "ramp" : "p75",
  scored_on_ramp: info[id].metrics.objective_balanced,
  scored_on_p75: info[id].metrics.objective_balanced_p75,
}));

// Does the ranking of strategies hold under each tree effect? (1,000 trees)
const byTree: Record<string, unknown>[] = [];
for (const opt of TREE_OPTIONS) {
  const set = { ...DEFAULT, tree: opt };
  const rand = [1, 2, 3, 4, 5].map((s) => runStrategy("random", 1000, set, s));
  const res: Record<string, ReturnType<typeof evaluate>> = {};
  for (const s of ["temperature_first", "heat_x_exposure", "model_static"] as const) res[s] = runStrategy(s, 1000, set);
  const ref = res.temperature_first.objective_balanced;
  byTree.push({
    tree_effect: opt,
    random_mean: round(mean(rand.map((r) => r.objective_balanced)), 3),
    temperature_first: ref,
    heat_x_exposure: res.heat_x_exposure.objective_balanced,
    model_static: res.model_static.objective_balanced,
    model_static_vs_temperature_first: round(res.model_static.objective_balanced / ref, 3),
    heat_x_exposure_vs_temperature_first: round(res.heat_x_exposure.objective_balanced / ref, 3),
  });
}
engine.restore(CP);
console.table(byTree);
writeJson("e5_stability.json", {
  base_setting: DEFAULT,
  candidates_with_capacity: candidates.length,
  top10pct_size: topK,
  variants: stability,
  focus_cross_evaluation_1000_trees: cross,
  heat_weight_cross_evaluation_1000_trees: heatCross,
  strategy_ranking_by_tree_effect_1000_trees: byTree,
});

// ===================================================== E6 strategy ranking under alternative heat maps
// Plans are made with each heat map and scored both on the main map's objective and on that map's own.
log("E6: strategy ranking under alternative heat maps");
const e6: Record<string, unknown>[] = [];
for (const map of ["main", ...Object.keys(ALT)]) {
  const set: Setting = map === "main" ? DEFAULT : { ...DEFAULT, heatMap: map };
  const wOwn = map === "main" ? W.balanced_ramp : cellWeights(engine, "balanced", { temp: ALT[map] }).w;
  const score = (s: Strategy, seed = 1) => {
    runStrategy(s, 1000, set, seed);
    const d = cooling();
    return { main: weighted(W.balanced_ramp, d), own: weighted(wOwn, d) };
  };
  const rand = [1, 2, 3].map((seed) => score("random", seed));
  const res = { temperature_first: score("temperature_first"), heat_x_exposure: score("heat_x_exposure"), model_static: score("model_static") };
  for (const obj of ["own", "main"] as const) {
    const ref = res.temperature_first[obj];
    e6.push({
      heat_map: map, scored_on: obj === "own" ? "same heat map" : "main heat map",
      random_vs_temperature_first: round(mean(rand.map((r) => r[obj])) / ref, 3),
      heat_x_exposure_vs_temperature_first: round(res.heat_x_exposure[obj] / ref, 3),
      model_static_vs_temperature_first: round(res.model_static[obj] / ref, 3),
    });
  }
}
engine.restore(CP);
console.table(e6);
writeJson("e6_heatmap_strategies.json", { budget: 1000, setting: DEFAULT, rows: e6 });

// Figure-ready priority map for the default setting.
useTreeEffect(DEFAULT.tree);
const sc = computeScores(engine, DEFAULT.focus);
writeCsv("maps/priority_default.csv", [...Array(n).keys()].map((i) => ({
  cell: i, lon: round(cellCenter(g, i)[0], 6), lat: round(cellCenter(g, i)[1], 6), base_temp_C: round(T0[i], 2),
  capacity: sc.capacity[i], exposure: round(sc.exposure[i], 4), benefit_per_tree: round(sc.benefit[i], 6), priority: round(sc.priority[i], 4),
})));
log("done");
