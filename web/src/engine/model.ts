/** The heat model exported by pipeline/07_train_models.py (signed linear, tree effect calibrated). */
export type TreeEffectOption = { id: string; label: string; c_per_10pp: number; factor: number };

export type Model = {
  type: string;
  target: string;
  features: string[];
  labels: Record<string, string>;
  mean: number[];
  std: number[];
  coef: number[];
  intercept: number;
  cv: { r2: number; mae_c: number; method: string; r2_1200m?: number };
  n_train: number;
  neighbourhood?: { bases: string[]; radii: number[] };
  tree_features?: string[];
  tree_calibration?: { applied_factor: number; options: TreeEffectOption[] };
  report?: Record<string, unknown>;
  /** Coefficients as exported (before any in-app tree-effect switch). */
  coefExported?: number[];
};

export async function loadModel(url: string): Promise<Model | null> {
  const res = await fetch(url).catch(() => null);
  if (!res || !res.ok) return null;
  const m: Model = await res.json();
  m.coefExported = m.coef.slice();
  return m;
}

/** Switch the tree effect between the calibration options (rescales the tree coefficients). */
export function setTreeEffect(m: Model, optionId: string): boolean {
  const cal = m.tree_calibration;
  const opt = cal?.options.find((o) => o.id === optionId);
  if (!cal || !opt || !m.coefExported) return false;
  const rel = opt.factor / cal.applied_factor;
  const treeSet = new Set(m.tree_features ?? m.features.filter((f) => f.startsWith("tree_frac")));
  m.coef = m.coefExported.map((c, k) => (treeSet.has(m.features[k]) ? c * rel : c));
  return true;
}

/** Value of a model feature for cell i (handles the log transform). */
export function featureValue(name: string, L: Record<string, Float32Array>, i: number): number {
  if (name === "log_dist_water") {
    const d = L.dist_water_m?.[i];
    return d === undefined || Number.isNaN(d) ? NaN : Math.log1p(d);
  }
  const arr = L[name];
  return arr ? arr[i] : NaN;
}

/** Per-feature contributions (deg C relative to the area average) for cell i. */
export function contributions(m: Model, L: Record<string, Float32Array>, i: number) {
  return m.features.map((f, k) => {
    const x = featureValue(f, L, i);
    const z = Number.isFinite(x) ? (x - m.mean[k]) / m.std[k] : 0;
    const value = m.coef[k] * z;
    const base = m.labels[f] ?? f;
    // A cooling factor that pushes the cell hotter means there is *little* of it, and vice versa.
    const label = (m.coef[k] < 0 && value > 0) || (m.coef[k] > 0 && value < 0) ? `low ${base}` : base;
    return { feature: f, label, value };
  });
}

export function predict(m: Model, L: Record<string, Float32Array>, i: number): number {
  let s = m.intercept;
  for (let k = 0; k < m.features.length; k++) {
    const x = featureValue(m.features[k], L, i);
    if (Number.isFinite(x)) s += (m.coef[k] * (x - m.mean[k])) / m.std[k];
  }
  return s;
}

/** deg C change per unit change of a feature (0 if the model doesn't use it). */
export function slope(m: Model, feature: string): number {
  const k = m.features.indexOf(feature);
  return k < 0 ? 0 : m.coef[k] / m.std[k];
}
