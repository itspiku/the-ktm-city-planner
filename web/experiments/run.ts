/**
 * Research experiments, run on the app's own engine so the paper's numbers match the app.
 *
 *   E3  Intervention simulation: cooling from ~12 street trees, a pocket park or cool roofs at sampled
 *       eligible sites, under each tree-effect option.
 *
 * All cooling numbers are MODELLED changes in summer surface temperature (Landsat LST), not measurements.
 *
 * Run (from web/):  npm run experiments
 * Out:              research/results/e3_*
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { FeatureCollection } from "geojson";
import { Engine, LngLat, PARK_TARGET, Snapshot } from "../src/engine/engine";
import { cellCenter, cellPoint, cellPolygon, loadGrid } from "../src/engine/grid";
import { loadModel, setTreeEffect } from "../src/engine/model";
import { FOCUS, Focus, HeatWeight, cellWeights, computeScores } from "../src/engine/planner";

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA = resolve(HERE, "../public/data");
const OUT = resolve(HERE, "../../research/results");
mkdirSync(OUT, { recursive: true });

// The engine's loaders use fetch(); serve the app's data files from disk.
globalThis.fetch = (async (url: string | URL) =>
  new Response(readFileSync(resolve(DATA, basename(String(url)))))) as typeof fetch;

// ------------------------------------------------------------------------------------------ settings
const E3_SAMPLES = 150;
const TREE_OPTIONS = ["model", "consensus", "observed"] as const;
type TreeOption = (typeof TREE_OPTIONS)[number];
type Setting = { tree: TreeOption; focus: Focus; heat: HeatWeight };
const DEFAULT: Setting = { tree: "consensus", focus: "balanced", heat: "ramp" };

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

// Weights for scoring cooling: fixed at the unedited map.
const FOCI = Object.keys(FOCUS) as Focus[];
const W: Record<string, Float32Array> = {};
for (const f of FOCI) W[`${f}_ramp`] = cellWeights(engine, f).w;
W.balanced_p75 = cellWeights(engine, "balanced", { heat: "p75" }).w;
const T0 = engine.displayBase.slice();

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
const quantile = (a: number[], q: number) => {
  const s = a.slice().sort((x, y) => x - y);
  return s.length ? s[Math.min(s.length - 1, Math.round(q * (s.length - 1)))] : NaN;
};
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
const weighted = (w: Float32Array, d: Float64Array) => {
  let s = 0;
  for (let i = 0; i < n; i++) s += w[i] * d[i];
  return s;
};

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

log("done");
