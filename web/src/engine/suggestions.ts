import { Engine, LngLat, PARK_TARGET } from "./engine";
import { cellCenter, cellPoint, cellPolygon } from "./grid";

export type ActionKind = "trees" | "roofs" | "park";

export type SuggestionOption = {
  kind: ActionKind;
  title: string;
  /** Mean change (deg C) over the ~210 m x 210 m area around the spot. */
  delta: number;
  apply: () => void;
};

export type Suggestion = {
  id: string;
  cell: number;
  center: LngLat;
  reason: string;
  /** Best first. */
  options: SuggestionOption[];
};

const TITLE: Record<ActionKind, string> = {
  trees: "Plant ~12 street trees",
  roofs: "Cool roofs on this block",
  park: "Pocket park on open ground",
};

/** Up to `count` well-separated hot spots where people live and walk, each with modelled options. */
export function computeSuggestions(engine: Engine, count = 8): Suggestion[] {
  if (!engine.canEdit) return [];
  const { g, L } = engine;
  const n = engine.n;
  const temp = engine.displayBase;
  const p5 = engine.percentile(5), p95 = engine.percentile(95);
  const pop = L.pop ?? new Float32Array(n);
  const ped = L.ped_len_m ?? new Float32Array(n);
  const people = new Float32Array(n);
  let maxPeople = 1e-6;
  for (let i = 0; i < n; i++) {
    people[i] = (Number.isFinite(pop[i]) ? pop[i] : 0) + (Number.isFinite(ped[i]) ? ped[i] : 0) * 0.2;
    maxPeople = Math.max(maxPeople, people[i]);
  }

  const score = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(temp[i]) || L.water_frac[i] > 0.4) continue;
    const heat = Math.min(1, Math.max(0, (temp[i] - p5) / (p95 - p5)));
    score[i] = heat * heat * (0.4 + (0.6 * people[i]) / maxPeople) * (1 - Math.min(1, L.tree_frac[i]));
  }

  // Greedy pick with ~240 m spacing so suggestions spread across the area.
  const order = Array.from(score.keys()).filter((i) => score[i] > 0).sort((a, b) => score[b] - score[a]);
  const picked: number[] = [];
  const minSep = Math.round(240 / g.cellM);
  for (const i of order) {
    const r = Math.floor(i / g.cols), c = i % g.cols;
    if (picked.every((j) => Math.max(Math.abs(Math.floor(j / g.cols) - r), Math.abs((j % g.cols) - c)) >= minSep)) {
      picked.push(i);
      if (picked.length >= count) break;
    }
  }

  return picked.map((cell) => {
    const area = neighbours(engine, cell, 3); // 7 x 7 cells, ~210 m
    const block = neighbours(engine, cell, 1); // 3 x 3 cells, ~90 m
    const heritage = (L.heritage?.[cell] ?? 0) > 0;
    const openish = (L.open_space?.[cell] ?? 0) > 0 || L.bare_frac[cell] > 0.25 ||
      (L.built_frac[cell] - L.bldg_cover[cell] > 0.5 && L.bldg_cover[cell] < 0.15);

    const runs: { kind: ActionKind; run: () => void }[] = [
      { kind: "trees", run: () => engine.addTrees(treeSpots(engine, cell, 12)) },
    ];
    if (engine.buildingIdsInCells(block).length) {
      runs.push({ kind: "roofs", run: () => engine.coolRoof(engine.buildingIdsInCells(block)) });
    }
    if (openish && !heritage) {
      const poly = cellPolygon(g, cell);
      runs.push({ kind: "park", run: () => engine.applyPolygon(poly, PARK_TARGET, { kind: "park", polygon: poly }, true) });
    }
    const options = runs
      .map((o) => ({ kind: o.kind, title: TITLE[o.kind], delta: engine.simulate(o.run, area).meanChange, apply: o.run }))
      .sort((a, b) => a.delta - b.delta);

    const bits = [
      `${temp[cell].toFixed(1)} °C summer surface`,
      `${Math.round(L.tree_frac[cell] * 100)}% trees`,
      `${Math.round(L.bldg_cover[cell] * 100)}% roofs`,
    ];
    if (pop[cell] > 0.5) bits.push(`~${Math.round(pop[cell])} residents/cell`);
    if (heritage) bits.push("heritage zone");
    return { id: `s${cell}`, cell, center: cellCenter(g, cell), reason: bits.join(" · "), options };
  });
}

function neighbours(engine: Engine, cell: number, radius: number): number[] {
  const { rows, cols } = engine.g;
  const r = Math.floor(cell / cols), c = cell % cols;
  const out: number[] = [];
  for (let dr = -radius; dr <= radius; dr++)
    for (let dc = -radius; dc <= radius; dc++) {
      const rr = r + dr, cc = c + dc;
      if (rr >= 0 && cc >= 0 && rr < rows && cc < cols) out.push(rr * cols + cc);
    }
  return out;
}

/** Up to `max` tree positions in the cell that are not on a building. */
function treeSpots(engine: Engine, cell: number, max: number): LngLat[] {
  const out: LngLat[] = [];
  const S = 6;
  for (let a = 0; a < S && out.length < max; a++)
    for (let b = 0; b < S && out.length < max; b++) {
      const p = cellPoint(engine.g, cell, (a + 0.5) / S, (b + 0.5) / S);
      if (!engine.onBuilding(p)) out.push(p);
    }
  return out;
}
