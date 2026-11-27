/**
 * Sensitivity of the 1,000-tree plan to the planner's own assumptions (PLANNER in src/engine/planner.ts).
 * For each value: overlap of planted cells with the default plan (Jaccard), mean temperature at planted
 * spots, and share of trees near schools/clinics. Consensus tree effect, balanced focus.
 *
 * Run (from web/):  npm run sensitivity
 * Out:              research/results/s_planner_assumptions.json
 */
import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Engine } from "../src/engine/engine";
import { loadGrid } from "../src/engine/grid";
import { loadModel } from "../src/engine/model";
import { PLANNER, computeScores, makePlan } from "../src/engine/planner";

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA = resolve(HERE, "../public/data");
globalThis.fetch = (async (url: string | URL) =>
  new Response(readFileSync(resolve(DATA, basename(String(url)))))) as typeof fetch;

const engine = new Engine((await loadGrid("grid.json"))!, (await loadModel("model.json"))!, null);
const DEFAULTS = { ...PLANNER };
const SWEEPS: Record<keyof typeof PLANNER, number[]> = {
  vulnerableRadiusM: [50, 75, 100, 150],
  heritageCapacity: [0, 0.25, 0.5, 1],
  exposureFloor: [0, 0.15, 0.5, 1],
};

function plan() {
  const s = computeScores(engine, "balanced");
  const p = makePlan(engine, s, 1000);
  return { cells: new Set(p.alloc.keys()), heat: p.plantedHeat, nearSchools: p.shareNearVulnerable, sites: p.sites.length };
}
const jaccard = (a: Set<number>, b: Set<number>) => {
  let i = 0;
  for (const x of a) if (b.has(x)) i++;
  return i / (a.size + b.size - i);
};

const base = plan();
const out: Record<string, unknown[]> = {};
for (const [key, values] of Object.entries(SWEEPS) as [keyof typeof PLANNER, number[]][]) {
  out[key] = values.map((v) => {
    Object.assign(PLANNER, DEFAULTS, { [key]: v });
    const p = plan();
    return {
      value: v, is_default: v === DEFAULTS[key],
      jaccard_vs_default: Math.round(jaccard(p.cells, base.cells) * 1000) / 1000,
      planted_mean_temp_C: Math.round(p.heat * 100) / 100,
      share_near_school_clinic: Math.round(p.nearSchools * 1000) / 1000,
      sites: p.sites,
    };
  });
  console.log(key);
  console.table(out[key]);
}
Object.assign(PLANNER, DEFAULTS);
writeFileSync(resolve(HERE, "../../research/results/s_planner_assumptions.json"),
  JSON.stringify({ budget: 1000, defaults: DEFAULTS, sweeps: out }, null, 1));
