import { useEffect, useMemo, useRef, useState } from "react";
import maplibregl, { GeoJSONSource, Map as MLMap, MapMouseEvent } from "maplibre-gl";
import * as turf from "@turf/turf";
import type { Feature, FeatureCollection } from "geojson";
import { AREA, BASEMAP_STYLE } from "../config";
import type { Engine, LngLat } from "../engine/engine";
import { cellPolygon } from "../engine/grid";
import { changeColor, heatColor, priorityColor } from "./colors";
import { LandmarkPins } from "./landmarks";
import { applyBasemapTheme, applyOverlayTheme, buildingRamp, captureBasemap, PALETTES, Theme } from "./theme";

export type LayerKey = "heat" | "buildings" | "roads" | "green" | "water" | "poi" | "heritage" | "terrain" | "landmarks";

/** MapLibre layers behind each layer toggle (heat, terrain and landmarks are handled separately). */
export const LAYER_IDS: Partial<Record<LayerKey, string[]>> = {
  buildings: ["buildings-3d"],
  roads: ["roads-line"],
  green: ["green-fill"],
  water: ["water-fill", "water-line"],
  poi: ["poi-circle"],
  heritage: ["heritage-fill", "heritage-line"],
  terrain: ["hillshade"],
};

// Free global elevation tiles (Terrarium encoding, AWS Open Data). No API key.
const DEM_TILES = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
const DEM_ATTRIBUTION = 'Terrain: <a href="https://registry.opendata.aws/terrain-tiles/">Mapzen / AWS Terrain Tiles</a>';
// The study area spans only ~140 m of relief; a little exaggeration makes Swoyambhu hill and the
// valley rim read clearly without looking fake.
const TERRAIN_EXAGGERATION = 1.6;

export type GeoData = Record<"buildings" | "roads" | "green" | "water" | "poi" | "heritage", FeatureCollection>;

export type ClickInfo = { lngLat: LngLat; buildingId?: string; buildingProps?: Record<string, unknown> };

type Props = {
  data: GeoData;
  engine: Engine | null;
  version: number;
  view: "temp" | "change" | "priority";
  priority?: Float32Array | null;
  planCells?: number[];
  visible: Record<LayerKey, boolean>;
  drawing: boolean;
  draft: LngLat[];
  draftKind: "line" | "polygon" | null;
  selectedCell: number | null;
  flyTo: LngLat | null;
  colorRange: [number, number];
  theme: Theme;
  onClick: (info: ClickInfo) => void;
  onDoubleClick: () => void;
  onLandmark?: (lngLat: LngLat, cell: number) => void;
};

const { west, south, east, north } = AREA.bbox;
const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };
const fc = (features: Feature[]): FeatureCollection => ({ type: "FeatureCollection", features });
/** A map can be removed (hot reload, remount) between render and effect: only touch a live one. */
const alive = (m: MLMap | null): m is MLMap => !!m && !!(m as unknown as { style?: unknown }).style && !!m.getLayer("buildings-3d");

export default function CityMap(props: Props) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const [ready, setReady] = useState(false);
  const basemapIds = useRef<string[]>([]);
  const pinsRef = useRef<LandmarkPins | null>(null);
  const cb = useRef(props);
  cb.current = props;

  // ---------------------------------------------------------------- map setup
  useEffect(() => {
    if (!container.current) return;
    setReady(false);
    const map = new maplibregl.Map({
      container: container.current,
      style: BASEMAP_STYLE,
      // Opening shot: looking west over the hot core (Tundikhel, New Road) to cool Swoyambhu hill and the valley rim.
      center: [85.3075, 27.7068],
      zoom: 14.95,
      pitch: 68,
      bearing: -70,
      maxPitch: 80,
      maxBounds: [[west - 0.03, south - 0.03], [east + 0.03, north + 0.03]],
      attributionControl: { compact: true },
    });
    mapRef.current = map;
    if (import.meta.env.DEV) (window as unknown as { __map: MLMap }).__map = map;
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
    map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-right");

    map.on("load", () => {
      for (const layer of map.getStyle().layers ?? []) {
        if ("source-layer" in layer && layer["source-layer"] === "building") {
          map.setLayoutProperty(layer.id, "visibility", "none");
        }
      }
      basemapIds.current = (map.getStyle().layers ?? []).map((l) => l.id);
      captureBasemap(map, basemapIds.current);

      // Elevation: one source drives the 3D terrain, a second the hill shading (MapLibre advises
      // separate sources for the two).
      for (const id of ["terrain-dem", "hillshade-dem"]) {
        map.addSource(id, {
          type: "raster-dem", tiles: [DEM_TILES], tileSize: 256, encoding: "terrarium", maxzoom: 15, attribution: DEM_ATTRIBUTION,
        });
      }
      map.addLayer({ id: "hillshade", type: "hillshade", source: "hillshade-dem", paint: { "hillshade-illumination-direction": 110 } });

      const d = cb.current.data;
      for (const k of Object.keys(d) as (keyof GeoData)[]) map.addSource(k, { type: "geojson", data: d[k] });
      for (const k of ["heat", "user-shapes", "trees", "selected", "draft", "plan"]) map.addSource(k, { type: "geojson", data: EMPTY });
      map.addSource("bbox", {
        type: "geojson",
        data: {
          type: "Feature", properties: {},
          geometry: { type: "Polygon", coordinates: [[[west, south], [east, south], [east, north], [west, north], [west, south]]] },
        },
      });

      // Bottom to top.
      map.addLayer({ id: "green-fill", type: "fill", source: "green", paint: { "fill-color": "#7fbf7b", "fill-opacity": 0.5 } });
      map.addLayer({
        id: "water-fill", type: "fill", source: "water",
        filter: ["in", ["geometry-type"], ["literal", ["Polygon", "MultiPolygon"]]],
        paint: { "fill-color": "#6baed6", "fill-opacity": 0.85 },
      });
      map.addLayer({
        id: "water-line", type: "line", source: "water",
        filter: ["in", ["geometry-type"], ["literal", ["LineString", "MultiLineString"]]],
        paint: { "line-color": "#4292c6", "line-width": 3 },
      });
      map.addLayer({ id: "heat-fill", type: "fill", source: "heat", paint: { "fill-opacity": 0 } });
      map.addLayer({
        id: "user-fill", type: "fill", source: "user-shapes",
        filter: ["!=", ["get", "kind"], "build"],
        paint: {
          "fill-color": ["match", ["get", "kind"], "park", "#41ab5d", "pond", "#2171b5", "#cccccc"],
          "fill-opacity": 0.45,
          "fill-outline-color": "#1f2328",
        },
      });
      map.addLayer({
        id: "roads-line", type: "line", source: "roads",
        paint: {
          "line-color": "#8d8d8d",
          "line-width": ["match", ["get", "highway"], ["trunk", "primary"], 4, ["secondary", "tertiary"], 3,
            ["residential", "unclassified", "service"], 1.6, 1],
        },
      });
      map.addLayer({ id: "heritage-fill", type: "fill", source: "heritage", paint: { "fill-color": "#984ea3", "fill-opacity": 0.12 } });
      map.addLayer({
        id: "heritage-line", type: "line", source: "heritage",
        paint: { "line-color": "#984ea3", "line-width": 2, "line-dasharray": [3, 2] },
      });
      map.addLayer({ id: "plan-line", type: "line", source: "plan", paint: { "line-color": "#00441b", "line-width": 2 } });
      map.addLayer({ id: "selected-line", type: "line", source: "selected", paint: { "line-color": "#111", "line-width": 3 } });
      map.addLayer({
        id: "buildings-3d", type: "fill-extrusion", source: "buildings",
        paint: {
          "fill-extrusion-color": buildingColor([]),
          "fill-extrusion-height": ["get", "height_m"],
          "fill-extrusion-base": 0,
          "fill-extrusion-opacity": 0.92,
        },
      });
      map.addLayer({
        id: "new-blocks", type: "fill-extrusion", source: "user-shapes",
        filter: ["==", ["get", "kind"], "build"],
        paint: {
          "fill-extrusion-color": ["match", ["get", "template"], "green", "#c7e9c0", "courtyard", "#e6d3a3", "#bdbdbd"],
          "fill-extrusion-height": ["get", "height"],
          "fill-extrusion-opacity": 0.85,
        },
      });
      map.addLayer({
        id: "trees-3d", type: "fill-extrusion", source: "trees",
        paint: { "fill-extrusion-color": "#238b45", "fill-extrusion-height": 7, "fill-extrusion-base": 1.5 },
      });
      map.addLayer({
        id: "poi-circle", type: "circle", source: "poi",
        filter: ["in", ["get", "kind"], ["literal", ["water_tap", "drinking_water", "fountain", "water_well", "place_of_worship"]]],
        paint: {
          "circle-radius": 4,
          "circle-color": ["match", ["get", "kind"], "place_of_worship", "#d95f02", "#2171b5"],
          "circle-stroke-color": "#fff", "circle-stroke-width": 1,
        },
      });
      map.addLayer({
        id: "draft-line", type: "line", source: "draft",
        filter: ["==", ["geometry-type"], "LineString"],
        paint: { "line-color": "#e41a1c", "line-width": 3, "line-dasharray": [2, 1] },
      });
      map.addLayer({
        id: "draft-pts", type: "circle", source: "draft",
        filter: ["==", ["geometry-type"], "Point"],
        paint: { "circle-radius": 5, "circle-color": "#fff", "circle-stroke-color": "#e41a1c", "circle-stroke-width": 2 },
      });
      map.addLayer({
        id: "bbox-outline", type: "line", source: "bbox",
        paint: { "line-color": "#e41a1c", "line-width": 2, "line-dasharray": [2, 2] },
      });
      setReady(true);
    });

    map.on("click", (e: MapMouseEvent) => {
      const info: ClickInfo = { lngLat: [e.lngLat.lng, e.lngLat.lat] };
      if (map.getLayer("buildings-3d")) {
        const f = map.queryRenderedFeatures(e.point, { layers: ["buildings-3d"] })[0];
        if (f) {
          info.buildingId = String(f.properties?.osm_id ?? "");
          info.buildingProps = f.properties ?? {};
        }
      }
      cb.current.onClick(info);
    });
    map.on("dblclick", (e) => {
      if (cb.current.drawing) {
        e.preventDefault();
        cb.current.onDoubleClick();
      }
    });

    return () => {
      setReady(false);
      mapRef.current = null;
      map.remove();
    };
  }, []);

  const map = ready && mapRef.current?.getLayer("buildings-3d") ? mapRef.current : null;

  // ----------------------------------------------------------- toggles & cursor
  useEffect(() => {
    if (!alive(map)) return;
    for (const [k, ids] of Object.entries(LAYER_IDS)) {
      for (const id of ids ?? []) map.setLayoutProperty(id, "visibility", props.visible[k as LayerKey] ? "visible" : "none");
    }
    if (props.drawing) map.doubleClickZoom.disable();
    else map.doubleClickZoom.enable();
    map.getCanvas().style.cursor = props.drawing ? "crosshair" : "";
  }, [map, props.visible, props.drawing]);

  // ------------------------------------------------------------ 3D terrain
  useEffect(() => {
    if (!alive(map)) return;
    map.setTerrain(props.visible.terrain ? { source: "terrain-dem", exaggeration: TERRAIN_EXAGGERATION } : null);
  }, [map, props.visible.terrain]);

  // ------------------------------------------------------- theme: basemap, sky, sun
  useEffect(() => {
    if (!alive(map)) return;
    applyBasemapTheme(map, basemapIds.current, props.theme);
    applyOverlayTheme(map, props.theme);
  }, [map, props.theme]);

  // ------------------------------------------------------- landmark pins
  useEffect(() => {
    const e = props.engine;
    if (!alive(map) || !e) return;
    const pins = new LandmarkPins(map, e, (lngLat, cell) => cb.current.onLandmark?.(lngLat, cell));
    pinsRef.current = pins;
    return () => {
      pins.destroy();
      pinsRef.current = null;
    };
  }, [map, props.engine]);

  useEffect(() => {
    const pins = pinsRef.current;
    if (!pins || !props.engine) return;
    pins.update(props.engine, props.colorRange, props.theme);
    pins.setVisible(props.visible.landmarks);
  }, [map, props.engine, props.version, props.colorRange, props.visible.landmarks, props.theme]);

  useEffect(() => {
    if (alive(map) && props.flyTo) map.flyTo({ center: props.flyTo, zoom: 17.2, pitch: 60, speed: 1.2 });
  }, [map, props.flyTo]);

  // ------------------------------------------------------------- user edits
  useEffect(() => {
    const e = props.engine;
    if (!alive(map) || !e) return;
    const removed = [...e.removed];
    map.setFilter("buildings-3d", removed.length ? ["!", ["in", ["get", "osm_id"], ["literal", removed]]] : null);
    (map.getSource("user-shapes") as GeoJSONSource).setData(
      fc(e.shapes.map((s) => ({
        type: "Feature",
        properties: { kind: s.kind, height: s.height ?? 0, template: s.template ?? "" },
        geometry: { type: "Polygon", coordinates: [closed(s.polygon)] },
      }))),
    );
    (map.getSource("trees") as GeoJSONSource).setData(
      fc(e.trees.map((p) => turf.circle(p, 0.0026, { steps: 10, units: "kilometers" }))),
    );
  }, [map, props.engine, props.version]);

  useEffect(() => {
    const e = props.engine;
    if (!alive(map)) return;
    const src = map.getSource("selected") as GeoJSONSource;
    src.setData(
      e && props.selectedCell !== null
        ? fc([{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: cellPolygon(e.g, props.selectedCell) } }])
        : EMPTY,
    );
  }, [map, props.engine, props.selectedCell]);

  useEffect(() => {
    if (!alive(map)) return;
    const pts = props.draft;
    const feats: Feature[] = pts.map((p) => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: p } }));
    if (pts.length > 1) {
      const path = props.draftKind === "polygon" && pts.length > 2 ? [...pts, pts[0]] : pts;
      feats.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: path } });
    }
    (map.getSource("draft") as GeoJSONSource).setData(fc(feats));
  }, [map, props.draft, props.draftKind]);

  // ------------------------------------------------- heat grid & building tint
  const cellIdx = useMemo(() => (props.engine ? Array.from({ length: props.engine.n }, (_, i) => i) : []), [props.engine]);

  useEffect(() => {
    const e = props.engine;
    if (!alive(map) || !e) return;
    (map.getSource("heat") as GeoJSONSource).setData(
      fc(cellIdx.map((i) => ({ type: "Feature", id: i, properties: {}, geometry: { type: "Polygon", coordinates: [cellPolygon(e.g, i)] } }))),
    );
  }, [map, props.engine, cellIdx]);

  useEffect(() => {
    const e = props.engine;
    if (!alive(map) || !e) return;
    const pr = props.priority;
    for (let i = 0; i < e.n; i++) {
      const v = e.display[i];
      map.setFeatureState(
        { source: "heat", id: i },
        Number.isFinite(v) ? { v, d: v - e.displayBase[i], p: pr ? pr[i] : 0 } : { v: null, d: null, p: 0 },
      );
    }
    const [lo, hi] = props.colorRange;
    const change = props.view === "change";
    const prio = props.view === "priority";
    const key = prio ? "p" : change ? "d" : "v";
    const val: maplibregl.ExpressionSpecification = ["coalesce", ["feature-state", key], -999];
    const stops = prio ? priorityStops() : change ? changeStops() : heatStops(lo, hi);
    map.setPaintProperty("heat-fill", "fill-color", ["interpolate", ["linear"], val, ...stops] as maplibregl.ExpressionSpecification);
    map.setPaintProperty("heat-fill", "fill-opacity", [
      "case",
      ["==", val, -999], 0,
      change ? ["<", ["abs", val], 0.02] : false, 0.12,
      prio ? ["<=", val, 0.001] : false, 0.05,
      prio ? 0.8 : PALETTES[props.theme].heatOpacity,
    ] as maplibregl.ExpressionSpecification);
    map.setLayoutProperty("heat-fill", "visibility", props.visible.heat ? "visible" : "none");

    // Tint each 3D building by the heat of its cell; cool roofs show white.
    let heatTint: maplibregl.ExpressionSpecification | null = null;
    if (props.visible.heat && !prio) {
      const fallback = change ? 0 : (lo + hi) / 2;
      const arr = Array.from(e.display, (v, i) => {
        const x = change ? v - e.displayBase[i] : v;
        return Number.isFinite(x) ? Math.round(x * 100) / 100 : fallback;
      });
      heatTint = [
        "case", ["has", "cell"],
        ["interpolate", ["linear"], ["at", ["get", "cell"], ["literal", arr]], ...stops],
        "#d9c3a0",
      ] as maplibregl.ExpressionSpecification;
    }
    map.setPaintProperty("buildings-3d", "fill-extrusion-color", buildingColor([...e.coolRoofs], heatTint, props.theme));
  }, [map, props.engine, props.version, props.view, props.colorRange, props.visible.heat, props.priority, props.theme, cellIdx]);

  // Outline the cells a tree-planting plan uses.
  useEffect(() => {
    const e = props.engine;
    if (!alive(map) || !e) return;
    (map.getSource("plan") as GeoJSONSource).setData(
      fc((props.planCells ?? []).map((i) => ({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: cellPolygon(e.g, i) } }))),
    );
  }, [map, props.engine, props.planCells]);

  return <div ref={container} className="map" />;
}

function closed(p: LngLat[]): LngLat[] {
  const [a, b] = [p[0], p[p.length - 1]];
  return a[0] === b[0] && a[1] === b[1] ? p : [...p, a];
}

function heatStops(lo: number, hi: number): (number | string)[] {
  const out: (number | string)[] = [];
  const n = 11;
  for (let k = 0; k < n; k++) {
    const v = lo + ((hi - lo) * k) / (n - 1);
    const c = heatColor(v, lo, hi);
    out.push(Number(v.toFixed(3)), `rgb(${c.map(Math.round).join(",")})`);
  }
  return out;
}

function priorityStops(): (number | string)[] {
  const out: (number | string)[] = [];
  for (const v of [0, 0.25, 0.5, 0.75, 1]) {
    const c = priorityColor(v);
    out.push(v, `rgb(${c.map(Math.round).join(",")})`);
  }
  return out;
}

function changeStops(): (number | string)[] {
  const out: (number | string)[] = [];
  for (const v of [-1.5, -1, -0.5, 0, 0.5, 1, 1.5]) {
    const c = changeColor(v);
    out.push(v, `rgb(${c.map(Math.round).join(",")})`);
  }
  return out;
}

function buildingColor(
  coolRoofIds: string[],
  heatTint: maplibregl.ExpressionSpecification | null = null,
  theme: Theme = "light",
): maplibregl.ExpressionSpecification {
  const ramp = (heatTint ?? buildingRamp(theme)) as maplibregl.ExpressionSpecification;
  if (!coolRoofIds.length) return ramp;
  return ["case", ["in", ["get", "osm_id"], ["literal", coolRoofIds]], "#ffffff", ramp];
}
