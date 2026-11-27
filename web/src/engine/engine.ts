import * as turf from "@turf/turf";
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from "geojson";
import { Grid, cellPoint, toCell } from "./grid";
import { Model, predict } from "./model";

/** Land-cover layers the tools edit directly. */
const BASE = ["tree_frac", "green_low_frac", "built_frac", "bare_frac", "water_frac"] as const;
/** Layers that can change after an edit, besides the neighbourhood means (copied for undo). */
const MUTABLE_FIXED = [...BASE, "albedo", "bldg_cover", "bldg_height_mean", "road_frac", "dist_water_m", "roof_cool_share"];
const NEIGHBOURHOOD = BASE.filter((b) => b !== "bare_frac");
const DEFAULT_RADII = [100, 300];

export const TREE_CANOPY_M2 = 30; // one young street tree, ~6 m crown
export const COOL_ROOF_ALBEDO_GAIN = 0.45; // white coating vs typical concrete / tin roof (~0.15 -> 0.6)
/**
 * Surface-temperature drop of a roof given a white coating, at the ~10:30 Landsat pass.
 * Literature-based ASSUMPTION, not learned from Kathmandu data (the satellite data cannot separate
 * bright roofs from bright, hot bare ground). Measured US roofs show white coatings 30-35 C cooler than
 * dark roofs at solar noon (LBNL: Taha, Sailor & Akbari; US DOE). Kathmandu roofs are lighter than black and
 * the pass is mid-morning, so we use roughly a quarter of that.
 */
export const COOL_ROOF_SURFACE_DROP_C = 8;
const MAX_TREE_FRAC = 0.9;

export type LngLat = [number, number];
type BuildingRec = { id: string; feature: Feature<Polygon | MultiPolygon>; area: number; cell: number };

export type Shape = { kind: "park" | "pond" | "build"; polygon: LngLat[]; height?: number; label?: string; template?: string };

export type Snapshot = {
  layers: Record<string, Float32Array>;
  trees: LngLat[];
  coolRoofs: string[];
  removed: string[];
  shapes: Shape[];
};

export type Target = Partial<Record<string, number>>;

export type BuildTemplate = {
  id: string;
  name: string;
  note: string;
  height: number;
  target: Target;
};

/** New-construction layout templates (fractions of each 30 m cell). */
export const TEMPLATES: BuildTemplate[] = [
  {
    id: "dense", name: "Dense RCC (typical today)", note: "Wall-to-wall concrete, almost no greenery, dark roofs",
    height: 15,
    target: { bldg_cover: 0.75, bldg_height_mean: 15, tree_frac: 0.02, green_low_frac: 0.02, built_frac: 0.96, bare_frac: 0, water_frac: 0, road_frac: 0.15, albedo: 0.14 },
  },
  {
    id: "courtyard", name: "Mid-rise with courtyards", note: "Same height, half the footprint, shaded courtyards (chowk)",
    height: 15,
    target: { bldg_cover: 0.5, bldg_height_mean: 15, tree_frac: 0.15, green_low_frac: 0.1, built_frac: 0.75, bare_frac: 0, water_frac: 0, road_frac: 0.1, albedo: 0.22 },
  },
  {
    id: "green", name: "Green, Newari-inspired", note: "Courtyards, ≥20% tree canopy, light-coloured roofs, permeable paving",
    height: 12,
    target: { bldg_cover: 0.45, bldg_height_mean: 12, tree_frac: 0.22, green_low_frac: 0.15, built_frac: 0.63, bare_frac: 0, water_frac: 0, road_frac: 0.08, albedo: 0.3, roof_cool_share: 0.45 },
  },
];
// Dense and courtyard layouts use ordinary (not cool) roofs.
TEMPLATES[0].target.roof_cool_share = 0;
TEMPLATES[1].target.roof_cool_share = 0;

export const PARK_TARGET: Target = {
  tree_frac: 0.45, green_low_frac: 0.4, built_frac: 0.05, bare_frac: 0.1, bldg_cover: 0, road_frac: 0.05, roof_cool_share: 0,
};
export const POND_TARGET: Target = {
  water_frac: 0.85, green_low_frac: 0.15, tree_frac: 0, built_frac: 0, bare_frac: 0, bldg_cover: 0, road_frac: 0, albedo: 0.08, roof_cool_share: 0,
};

function disk(radiusCells: number): [number, number][] {
  const r = Math.ceil(radiusCells);
  const out: [number, number][] = [];
  for (let dy = -r; dy <= r; dy++)
    for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= radiusCells * radiusCells) out.push([dy, dx]);
  return out;
}

export class Engine {
  readonly g: Grid;
  readonly model: Model | null;
  readonly n: number;
  /** Current (edited) layers. */
  L: Record<string, Float32Array>;
  /** Observed satellite LST (NaN where cloudy / missing). */
  readonly lst: Float32Array;
  basePred: Float32Array;
  pred: Float32Array;
  /** Temperature shown on the map: observed + modelled change (or prediction where no observation). */
  display: Float32Array;
  displayBase: Float32Array;
  trees: LngLat[] = [];
  coolRoofs = new Set<string>();
  removed = new Set<string>();
  shapes: Shape[] = [];
  private history: Snapshot[] = [];
  private buildings = new Map<string, BuildingRec>();
  private byCell = new Map<number, BuildingRec[]>();
  readonly radii: number[];
  readonly disks: Record<number, [number, number][]>;
  private mutable: string[];
  /** Unedited copies of the editable layers (to re-baseline when the tree effect is switched). */
  private base0: Record<string, Float32Array> = {};
  private baseRoofShare: Float32Array;

  constructor(g: Grid, model: Model | null, buildings: FeatureCollection | null) {
    this.g = g;
    this.model = model;
    this.n = g.rows * g.cols;
    this.radii = model?.neighbourhood?.radii ?? DEFAULT_RADII;
    this.mutable = [...MUTABLE_FIXED, ...NEIGHBOURHOOD.flatMap((b) => this.radii.map((r) => `${b}_r${r}`))];
    this.L = {};
    for (const [k, v] of Object.entries(g.layers)) this.L[k] = v.slice();
    for (const k of this.mutable) if (!this.L[k]) this.L[k] = new Float32Array(this.n);
    this.lst = g.layers.lst ?? new Float32Array(this.n).fill(NaN);
    this.disks = Object.fromEntries(this.radii.map((r) => [r, disk(r / g.cellM)]));

    if (buildings) this.indexBuildings(buildings);

    // Recompute derived layers in the browser so the unedited state is exactly self-consistent.
    this.recomputeDistWater();
    this.recomputeNeighbourhood(0, g.rows - 1, 0, g.cols - 1);
    for (const k of this.mutable) this.base0[k] = this.L[k].slice();
    this.basePred = new Float32Array(this.n);
    this.pred = new Float32Array(this.n);
    this.display = new Float32Array(this.n);
    this.displayBase = new Float32Array(this.n);
    this.baseRoofShare = this.L.roof_cool_share.slice();
    this.rebaseline();
  }

  /** Recompute the unedited prediction and the display (after loading or switching the tree effect). */
  rebaseline() {
    const model = this.model;
    const L0 = { ...this.L, ...this.base0 };
    if (model) for (let i = 0; i < this.n; i++) this.basePred[i] = predict(model, L0, i);
    for (let i = 0; i < this.n; i++) {
      this.displayBase[i] = Number.isFinite(this.lst[i]) ? this.lst[i] : model ? this.basePred[i] : NaN;
    }
    this.display.set(this.displayBase);
    this.repredict(0, this.g.rows - 1, 0, this.g.cols - 1);
  }

  get maxRadius() {
    return Math.max(...this.radii);
  }

  get hasHeat() {
    return this.displayBase.some((v) => Number.isFinite(v));
  }
  get canEdit() {
    return this.model !== null;
  }
  get canUndo() {
    return this.history.length > 0;
  }

  // ------------------------------------------------------------------ buildings
  private indexBuildings(fc: FeatureCollection) {
    for (const f of fc.features) {
      if (!f.geometry || (f.geometry.type !== "Polygon" && f.geometry.type !== "MultiPolygon")) continue;
      const id = String(f.properties?.osm_id ?? "");
      if (!id) continue;
      const feat = f as Feature<Polygon | MultiPolygon>;
      const c = turf.centroid(feat).geometry.coordinates as LngLat;
      const cell = toCell(this.g, c[0], c[1]);
      if (cell < 0) continue;
      // Lets the map colour each building by the heat of its cell.
      if (f.properties) f.properties.cell = cell;
      const rec: BuildingRec = { id, feature: feat, area: turf.area(feat), cell };
      this.buildings.set(id, rec);
      // Index the building in every cell its bounding box touches.
      for (const i of this.cellsInBBox(turf.bbox(feat) as [number, number, number, number], 0)) {
        const list = this.byCell.get(i);
        if (list) list.push(rec);
        else this.byCell.set(i, [rec]);
      }
    }
  }

  /** Cells overlapped by a lon/lat bounding box, padded by `pad` cells. */
  private cellsInBBox([w, s, e, n]: [number, number, number, number], pad: number): number[] {
    const corners = [toCell(this.g, w, n), toCell(this.g, e, n), toCell(this.g, w, s), toCell(this.g, e, s)].filter((c) => c >= 0);
    if (!corners.length) return [];
    const rs = corners.map((c) => Math.floor(c / this.g.cols));
    const cs = corners.map((c) => c % this.g.cols);
    const out: number[] = [];
    for (let r = Math.max(0, Math.min(...rs) - pad); r <= Math.min(this.g.rows - 1, Math.max(...rs) + pad); r++)
      for (let c = Math.max(0, Math.min(...cs) - pad); c <= Math.min(this.g.cols - 1, Math.max(...cs) + pad); c++) {
        out.push(r * this.g.cols + c);
      }
    return out;
  }

  /** Share of each cell's area covered by a building's footprint (sampled on a ~2 m lattice). */
  private footprintShares(b: BuildingRec): Map<number, number> {
    const [w, s, e, n] = turf.bbox(b.feature);
    const midLat = ((s + n) / 2) * (Math.PI / 180);
    const widthM = (e - w) * 111320 * Math.cos(midLat), heightM = (n - s) * 110540;
    const step = Math.max(1.5, Math.sqrt((widthM * heightM) / 600)); // at most ~600 samples
    const nx = Math.max(1, Math.round(widthM / step)), ny = Math.max(1, Math.round(heightM / step));
    const counts = new Map<number, number>();
    let inside = 0;
    for (let a = 0; a < nx; a++)
      for (let c = 0; c < ny; c++) {
        const p: LngLat = [w + ((a + 0.5) / nx) * (e - w), s + ((c + 0.5) / ny) * (n - s)];
        if (!turf.booleanPointInPolygon(p, b.feature)) continue;
        const i = toCell(this.g, p[0], p[1]);
        if (i < 0) continue;
        counts.set(i, (counts.get(i) ?? 0) + 1);
        inside++;
      }
    const cellArea = this.g.cellM * this.g.cellM;
    const out = new Map<number, number>();
    if (!inside) {
      out.set(b.cell, Math.min(1, b.area / cellArea));
      return out;
    }
    for (const [i, k] of counts) out.set(i, Math.min(1, ((k / inside) * b.area) / cellArea));
    return out;
  }

  /** True if the point falls on a (not removed) building footprint. */
  onBuilding(p: LngLat): boolean {
    const cell = toCell(this.g, p[0], p[1]);
    if (cell < 0) return false;
    const r0 = Math.floor(cell / this.g.cols), c0 = cell % this.g.cols;
    const pt = turf.point(p);
    for (let dr = -1; dr <= 1; dr++)
      for (let dc = -1; dc <= 1; dc++) {
        const r = r0 + dr, c = c0 + dc;
        if (r < 0 || c < 0 || r >= this.g.rows || c >= this.g.cols) continue;
        for (const b of this.byCell.get(r * this.g.cols + c) ?? []) {
          if (!this.removed.has(b.id) && turf.booleanPointInPolygon(pt, b.feature)) return true;
        }
      }
    return false;
  }

  buildingIdsInCells(cells: number[]): string[] {
    const ids = new Set(cells.flatMap((c) => (this.byCell.get(c) ?? []).map((b) => b.id)));
    return [...ids].filter((id) => !this.removed.has(id));
  }

  buildingIdsInPolygon(poly: LngLat[]): string[] {
    const pg = turf.polygon([closeRing(poly)]);
    const ids: string[] = [];
    for (const b of this.buildings.values()) {
      if (this.removed.has(b.id)) continue;
      const c = turf.centroid(b.feature);
      if (turf.booleanPointInPolygon(c, pg)) ids.push(b.id);
    }
    return ids;
  }

  // ------------------------------------------------------------------ history
  private capture(): Snapshot {
    const layers: Record<string, Float32Array> = {};
    for (const k of this.mutable) layers[k] = this.L[k].slice();
    return {
      layers,
      trees: [...this.trees],
      coolRoofs: [...this.coolRoofs],
      removed: [...this.removed],
      shapes: [...this.shapes],
    };
  }

  private apply(s: Snapshot) {
    for (const k of this.mutable) this.L[k] = s.layers[k];
    this.trees = s.trees;
    this.coolRoofs = new Set(s.coolRoofs);
    this.removed = new Set(s.removed);
    this.shapes = s.shapes;
    this.repredict(0, this.g.rows - 1, 0, this.g.cols - 1);
  }

  private snapshot() {
    this.history.push(this.capture());
    if (this.history.length > 40) this.history.shift();
  }

  undo() {
    const s = this.history.pop();
    if (s) this.apply(s);
  }

  /** Full copy of the editable state, not limited like the undo history (used by batch experiments). */
  checkpoint(): Snapshot {
    return this.capture();
  }

  /** Return to a checkpoint (it stays reusable) and clear the undo history. */
  restore(s: Snapshot) {
    const layers: Record<string, Float32Array> = {};
    for (const k of this.mutable) layers[k] = s.layers[k].slice();
    this.history = [];
    this.apply({ layers, trees: [...s.trees], coolRoofs: [...s.coolRoofs], removed: [...s.removed], shapes: [...s.shapes] });
  }

  reset() {
    if (this.history.length) {
      this.history.splice(1);
      this.undo();
    }
  }

  // ------------------------------------------------------------------ edits
  /** Add trees at the given points (points on buildings are skipped). Returns how many were planted. */
  addTrees(points: LngLat[]): { planted: number; skipped: number } {
    if (!this.canEdit) return { planted: 0, skipped: points.length };
    this.snapshot();
    const per = TREE_CANOPY_M2 / (this.g.cellM * this.g.cellM);
    let planted = 0, skipped = 0;
    const touched: number[] = [];
    for (const p of points) {
      const i = toCell(this.g, p[0], p[1]);
      if (i < 0 || this.onBuilding(p)) { skipped++; continue; }
      const L = this.L;
      const room = Math.min(MAX_TREE_FRAC, 1 - L.bldg_cover[i] - L.water_frac[i]) - L.tree_frac[i];
      const add = Math.min(per, room);
      if (add <= 0.002) { skipped++; continue; }
      L.tree_frac[i] += add;
      // The canopy replaces what was underneath: bare ground first, then paving, then grass.
      let rest = add;
      for (const k of ["bare_frac", "built_frac", "green_low_frac"] as const) {
        const take = Math.min(rest, Math.max(0, L[k][i] - (k === "built_frac" ? L.bldg_cover[i] : 0)));
        L[k][i] -= take;
        rest -= take;
      }
      L.road_frac[i] = Math.max(0, L.road_frac[i] - add * 0.5);
      this.trees.push(p);
      touched.push(i);
      planted++;
    }
    if (!planted) this.history.pop();
    else this.refresh(touched, false);
    return { planted, skipped };
  }

  /** Paint cool roofs on the given buildings. */
  coolRoof(ids: string[]): number {
    if (!this.canEdit) return 0;
    const fresh = ids.filter((id) => !this.coolRoofs.has(id) && this.buildings.has(id));
    if (!fresh.length) return 0;
    this.snapshot();
    const touched: number[] = [];
    for (const id of fresh) {
      const b = this.buildings.get(id)!;
      for (const [i, share] of this.footprintShares(b)) {
        const a = Number.isFinite(this.L.albedo[i]) ? this.L.albedo[i] : this.meanOf("albedo");
        this.L.albedo[i] = Math.min(0.65, a + share * COOL_ROOF_ALBEDO_GAIN);
        // Never more coated roof than there is roof in the cell.
        const cap = Math.max(this.L.bldg_cover[i], share);
        this.L.roof_cool_share[i] = Math.min(cap, this.L.roof_cool_share[i] + share);
        touched.push(i);
      }
      this.coolRoofs.add(id);
    }
    this.refresh(touched, false);
    return fresh.length;
  }

  /**
   * Blend cells covered by a polygon toward target land-cover values.
   * Heritage cells are skipped when `protectHeritage` is set. Buildings inside are removed.
   */
  applyPolygon(polygon: LngLat[], target: Target, shape: Shape, protectHeritage: boolean) {
    if (!this.canEdit || polygon.length < 3) return { cells: 0, heritageSkipped: 0, removed: 0 };
    const cover = this.coverage(polygon);
    let heritageSkipped = 0;
    const touched: number[] = [];
    this.snapshot();
    for (const [i, s] of cover) {
      if (protectHeritage && this.L.heritage?.[i] > 0) { heritageSkipped++; continue; }
      for (const [k, t] of Object.entries(target)) {
        const arr = this.L[k];
        const cur = Number.isFinite(arr[i]) ? arr[i] : t!;
        arr[i] = cur * (1 - s) + t! * s;
      }
      touched.push(i);
    }
    if (!touched.length) {
      this.history.pop();
      return { cells: 0, heritageSkipped, removed: 0 };
    }
    let removedCount = 0;
    if (target.bldg_cover !== undefined) {
      const inHeritage = (id: string) => (this.L.heritage?.[this.buildings.get(id)!.cell] ?? 0) > 0;
      for (const id of this.buildingIdsInPolygon(polygon)) {
        if (protectHeritage && inHeritage(id)) continue;
        this.removed.add(id);
        removedCount++;
      }
    }
    this.shapes.push(shape);
    this.refresh(touched, target.water_frac !== undefined);
    return { cells: touched.length, heritageSkipped, removed: removedCount };
  }

  /**
   * Run an edit, measure the result, then undo it.
   * Returns the mean change over `cells` (or over all changed cells) and the strongest cooling.
   */
  simulate(edit: () => void, cells?: number[]) {
    const before = this.history.length;
    edit();
    const changed = this.history.length > before;
    const stats = this.changeStats(cells);
    if (changed) this.undo();
    return stats;
  }

  // ------------------------------------------------------------------ analysis
  changeStats(cells?: number[]) {
    let sum = 0, count = 0, min = 0, mapSum = 0, mapCount = 0;
    const list = cells ?? [...Array(this.n).keys()];
    for (const i of list) {
      const d = this.display[i] - this.displayBase[i];
      if (!Number.isFinite(d)) continue;
      if (cells || Math.abs(d) > 0.02) { sum += d; count++; }
      if (d < min) min = d;
    }
    for (let i = 0; i < this.n; i++) {
      const d = this.display[i] - this.displayBase[i];
      if (Number.isFinite(d)) { mapSum += d; mapCount++; }
    }
    return {
      meanChange: count ? sum / count : 0,
      cellsChanged: count,
      strongest: min,
      areaMeanChange: mapCount ? mapSum / mapCount : 0,
    };
  }

  /** Percentile of the unedited temperature map (for colour scales and scores). */
  percentile(p: number): number {
    const v = Array.from(this.displayBase).filter(Number.isFinite).sort((a, b) => a - b);
    if (!v.length) return NaN;
    return v[Math.min(v.length - 1, Math.max(0, Math.round((p / 100) * (v.length - 1))))];
  }

  meanOf(layer: string): number {
    const a = this.L[layer];
    let s = 0, n = 0;
    for (let i = 0; i < a.length; i++) if (Number.isFinite(a[i])) { s += a[i]; n++; }
    return n ? s / n : 0;
  }

  /** Cells covered by a polygon and the share of each covered (4 x 4 sample points per cell). */
  coverage(polygon: LngLat[]): Map<number, number> {
    const pg = turf.polygon([closeRing(polygon)]);
    const [w, s, e, nth] = turf.bbox(pg);
    const corners = [toCell(this.g, w, nth), toCell(this.g, e, nth), toCell(this.g, w, s), toCell(this.g, e, s)];
    const valid = corners.filter((c) => c >= 0);
    const out = new Map<number, number>();
    if (!valid.length) return out;
    const rs = valid.map((c) => Math.floor(c / this.g.cols));
    const cs = valid.map((c) => c % this.g.cols);
    const r0 = Math.max(0, Math.min(...rs) - 2), r1 = Math.min(this.g.rows - 1, Math.max(...rs) + 2);
    const c0 = Math.max(0, Math.min(...cs) - 2), c1 = Math.min(this.g.cols - 1, Math.max(...cs) + 2);
    const S = 4;
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        const i = r * this.g.cols + c;
        let inside = 0;
        for (let a = 0; a < S; a++)
          for (let b = 0; b < S; b++) {
            if (turf.booleanPointInPolygon(cellPoint(this.g, i, (a + 0.5) / S, (b + 0.5) / S), pg)) inside++;
          }
        if (inside) out.set(i, inside / (S * S));
      }
    return out;
  }

  // ------------------------------------------------------------------ recompute
  private refresh(touched: number[], waterChanged: boolean) {
    const rows = touched.map((i) => Math.floor(i / this.g.cols));
    const cols = touched.map((i) => i % this.g.cols);
    const pad = Math.ceil(this.maxRadius / this.g.cellM);
    const r0 = Math.max(0, Math.min(...rows) - pad), r1 = Math.min(this.g.rows - 1, Math.max(...rows) + pad);
    const c0 = Math.max(0, Math.min(...cols) - pad), c1 = Math.min(this.g.cols - 1, Math.max(...cols) + pad);
    // Keep land-cover shares consistent (sum <= 1).
    for (const i of touched) {
      const L = this.L;
      const tot = BASE.reduce((s, k) => s + Math.max(0, L[k][i]), 0);
      if (tot > 1) for (const k of BASE) L[k][i] = Math.max(0, L[k][i]) / tot;
      L.built_frac[i] = Math.max(L.built_frac[i], Math.min(1, L.bldg_cover[i]));
    }
    this.recomputeNeighbourhood(r0, r1, c0, c1);
    if (waterChanged) {
      this.recomputeDistWater();
      this.repredict(0, this.g.rows - 1, 0, this.g.cols - 1);
    } else {
      this.repredict(r0, r1, c0, c1);
    }
  }

  private repredict(r0: number, r1: number, c0: number, c1: number) {
    if (!this.model) return;
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        const i = r * this.g.cols + c;
        this.pred[i] = predict(this.model, this.L, i);
        this.display[i] = this.displayBase[i] + (this.pred[i] - this.basePred[i])
          - COOL_ROOF_SURFACE_DROP_C * (this.L.roof_cool_share[i] - this.baseRoofShare[i]);
      }
  }

  /** Disk means within each neighbourhood radius, counting only in-grid cells (matches the Python pipeline). */
  private recomputeNeighbourhood(r0: number, r1: number, c0: number, c1: number) {
    const { rows, cols } = this.g;
    for (const radius of this.radii) {
      const offs = this.disks[radius];
      for (const base of NEIGHBOURHOOD) {
        const src = this.L[base];
        const dst = this.L[`${base}_r${radius}`];
        for (let r = r0; r <= r1; r++)
          for (let c = c0; c <= c1; c++) {
            let s = 0, n = 0;
            for (const [dy, dx] of offs) {
              const rr = r + dy, cc = c + dx;
              if (rr < 0 || cc < 0 || rr >= rows || cc >= cols) continue;
              const v = src[rr * cols + cc];
              s += Number.isFinite(v) ? v : 0;
              n++;
            }
            dst[r * cols + c] = n ? s / n : 0;
          }
      }
    }
  }

  /** Euclidean distance (m) from each cell to the nearest cell that is at least 30% water. */
  private recomputeDistWater() {
    const { rows, cols, cellM } = this.g;
    const water: number[] = [];
    for (let i = 0; i < this.n; i++) if (this.L.water_frac[i] >= 0.3) water.push(i);
    const d = this.L.dist_water_m;
    if (!water.length) { d.fill(5000); return; }
    const wr = water.map((i) => Math.floor(i / cols));
    const wc = water.map((i) => i % cols);
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        let best = Infinity;
        for (let k = 0; k < water.length; k++) {
          const dy = r - wr[k], dx = c - wc[k];
          const q = dy * dy + dx * dx;
          if (q < best) { best = q; if (q === 0) break; }
        }
        d[r * cols + c] = Math.sqrt(best) * cellM;
      }
  }
}

export function closeRing(p: LngLat[]): LngLat[] {
  if (!p.length) return p;
  const [a, b] = [p[0], p[p.length - 1]];
  return a[0] === b[0] && a[1] === b[1] ? p : [...p, a];
}
