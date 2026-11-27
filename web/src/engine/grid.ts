import proj4 from "proj4";

/** The 30 m analysis grid produced by pipeline/04_build_grid.py. */
export type Grid = {
  rows: number;
  cols: number;
  cellM: number;
  /** Affine transform [a, b, c, d, e, f]: x = a*col + b*row + c, y = d*col + e*row + f (UTM metres). */
  tf: number[];
  crs: string;
  vLon: Float64Array;
  vLat: Float64Array;
  layers: Record<string, Float32Array>;
  inputsFound: Record<string, boolean>;
};

const UTM45 = "+proj=utm +zone=45 +datum=WGS84 +units=m +no_defs";

export async function loadGrid(url: string): Promise<Grid | null> {
  const res = await fetch(url).catch(() => null);
  if (!res || !res.ok) return null;
  const j = await res.json();
  const layers: Record<string, Float32Array> = {};
  for (const [k, arr] of Object.entries<(number | null)[]>(j.layers)) {
    const f = new Float32Array(arr.length);
    for (let i = 0; i < arr.length; i++) f[i] = arr[i] === null ? NaN : (arr[i] as number);
    layers[k] = f;
  }
  if (j.meta.crs && !String(j.meta.crs).includes("32645")) {
    console.warn("Grid CRS is not EPSG:32645; cell lookup assumes UTM zone 45N.", j.meta.crs);
  }
  return {
    rows: j.meta.rows,
    cols: j.meta.cols,
    cellM: j.meta.cell_m,
    tf: j.meta.transform,
    crs: j.meta.crs,
    vLon: Float64Array.from(j.vertices.lon),
    vLat: Float64Array.from(j.vertices.lat),
    layers,
    inputsFound: j.meta.inputs_found ?? {},
  };
}

export function toUtm(lon: number, lat: number): [number, number] {
  return proj4("EPSG:4326", UTM45, [lon, lat]) as [number, number];
}

/** Index of the cell containing lon/lat, or -1 if outside the grid. */
export function toCell(g: Grid, lon: number, lat: number): number {
  const [x, y] = toUtm(lon, lat);
  const [a, , c, , e, f] = g.tf;
  const col = Math.floor((x - c) / a);
  const row = Math.floor((y - f) / e);
  if (row < 0 || col < 0 || row >= g.rows || col >= g.cols) return -1;
  return row * g.cols + col;
}

function vert(g: Grid, r: number, c: number): [number, number] {
  const k = r * (g.cols + 1) + c;
  return [g.vLon[k], g.vLat[k]];
}

export function cellPolygon(g: Grid, i: number): [number, number][] {
  const r = Math.floor(i / g.cols);
  const c = i % g.cols;
  return [vert(g, r, c), vert(g, r, c + 1), vert(g, r + 1, c + 1), vert(g, r + 1, c), vert(g, r, c)];
}

export function cellCenter(g: Grid, i: number): [number, number] {
  const p = cellPolygon(g, i);
  return [(p[0][0] + p[2][0]) / 2, (p[0][1] + p[2][1]) / 2];
}

/** Lon/lat of a point inside cell i at fractional position (u, v) in [0, 1]. */
export function cellPoint(g: Grid, i: number, u: number, v: number): [number, number] {
  const p = cellPolygon(g, i);
  const top: [number, number] = [p[0][0] + (p[1][0] - p[0][0]) * u, p[0][1] + (p[1][1] - p[0][1]) * u];
  const bot: [number, number] = [p[3][0] + (p[2][0] - p[3][0]) * u, p[3][1] + (p[2][1] - p[3][1]) * u];
  return [top[0] + (bot[0] - top[0]) * v, top[1] + (bot[1] - top[1]) * v];
}
