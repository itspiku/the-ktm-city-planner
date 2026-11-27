import { useCallback, useEffect, useMemo, useState } from "react";
import * as turf from "@turf/turf";
import type { FeatureCollection } from "geojson";
import CityMap, { ClickInfo, GeoData, LayerKey } from "./map/CityMap";
import { AREA, DATA_URL, JSON_URL } from "./config";
import { Engine, LngLat, PARK_TARGET, POND_TARGET, TEMPLATES } from "./engine/engine";
import { loadGrid, toCell } from "./engine/grid";
import { loadModel } from "./engine/model";
import { computeSuggestions, Suggestion } from "./engine/suggestions";
import { computeScores, Focus, makePlan, Plan, planGeoJSON, planSpots, Scores } from "./engine/planner";
import { setTreeEffect } from "./engine/model";
import { BuildOption, Honesty, Inspector, Legend, NewConstruction, Planner, Results, Suggestions } from "./ui/Panels";

type Tool = "inspect" | "tree" | "treeRow" | "park" | "pond" | "roof" | "roofArea" | "build";

const TOOLS: { id: Tool; icon: string; label: string; hint: string; draw?: "line" | "polygon" }[] = [
  { id: "inspect", icon: "🔍", label: "Inspect", hint: "Click anywhere to see how hot it is and why." },
  { id: "tree", icon: "🌳", label: "Tree", hint: "Click to plant a tree (not on rooftops)." },
  { id: "treeRow", icon: "🌲", label: "Tree row", hint: "Click along a street, then double-click or press Enter. One tree every 8 m.", draw: "line" },
  { id: "park", icon: "🌿", label: "Park", hint: "Click the corners of a park, then double-click or press Enter. Buildings inside are removed (not in heritage zones).", draw: "polygon" },
  { id: "pond", icon: "💧", label: "Pond", hint: "Draw a pond or restored pokhari, then double-click or press Enter.", draw: "polygon" },
  { id: "roof", icon: "⬜", label: "Cool roof", hint: "Click buildings to paint their roofs white." },
  { id: "roofArea", icon: "🏘", label: "Roofs in area", hint: "Draw an area: every roof inside gets a cool coating.", draw: "polygon" },
  { id: "build", icon: "🏗", label: "New build", hint: "Draw a plot for new construction, then compare layouts.", draw: "polygon" },
];

const LAYER_LABELS: Record<LayerKey, string> = {
  heat: "Heat map",
  buildings: "Buildings (3D)",
  roads: "Roads",
  green: "Parks & green (OSM)",
  water: "Water & rivers",
  poi: "Temples & water taps",
  heritage: "Heritage zones (approx.)",
};

const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };

async function fetchGeo(name: string): Promise<FeatureCollection> {
  try {
    const r = await fetch(DATA_URL(name));
    return r.ok ? await r.json() : EMPTY;
  } catch {
    return EMPTY;
  }
}

export default function App() {
  const [data, setData] = useState<GeoData | null>(null);
  const [engine, setEngine] = useState<Engine | null>(null);
  const [status, setStatus] = useState("Loading map data…");
  const [version, setVersion] = useState(0);
  const [view, setView] = useState<"temp" | "change" | "priority">("temp");
  const [focus, setFocus] = useState<Focus>("balanced");
  const [budget, setBudget] = useState(1000);
  const [effectId, setEffectId] = useState("consensus");
  const [scores, setScores] = useState<Scores | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [outcome, setOutcome] = useState<{ meanChange: number; strongest: number; cellsChanged: number } | null>(null);
  const [visible, setVisible] = useState<Record<LayerKey, boolean>>({
    heat: true, buildings: true, roads: true, green: false, water: true, poi: false, heritage: true,
  });
  const [tool, setTool] = useState<Tool>("inspect");
  const [draft, setDraft] = useState<LngLat[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [building, setBuilding] = useState<Record<string, unknown> | undefined>();
  const [flyTo, setFlyTo] = useState<LngLat | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [buildPlot, setBuildPlot] = useState<{ polygon: LngLat[]; options: BuildOption[] } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const bump = () => setVersion((v) => v + 1);
  const say = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? null : t)), 4000);
  };

  // ------------------------------------------------------------------ loading
  useEffect(() => {
    (async () => {
      const names = ["buildings", "roads", "green", "water", "poi", "heritage"] as const;
      const fcs = await Promise.all(names.map(fetchGeo));
      const geo = Object.fromEntries(names.map((n, i) => [n, fcs[i]])) as GeoData;
      setStatus("Loading heat data…");
      const [grid, model] = await Promise.all([loadGrid(JSON_URL("grid")), loadModel(JSON_URL("model"))]);
      if (!grid) {
        setData(geo);
        setStatus("No heat grid found. Run the data pipeline (see README).");
        return;
      }
      // The engine tags each building with its grid cell before the map draws it.
      const eng = new Engine(grid, model, geo.buildings);
      if (import.meta.env.DEV) (window as unknown as { __engine: Engine }).__engine = eng;
      setData(geo);
      setEngine(eng);
      setStatus(model ? "" : "Heat map loaded, but no model yet: editing tools are disabled.");
      window.setTimeout(() => {
        setSuggestions(computeSuggestions(eng));
        if (eng.canEdit) setScores(computeScores(eng, "balanced"));
      }, 50);
    })();
  }, []);

  const colorRange = useMemo<[number, number]>(
    () => (engine ? [engine.percentile(2), engine.percentile(98)] : [28, 38]),
    [engine],
  );

  const activeTool = TOOLS.find((t) => t.id === tool)!;
  const drawing = !!activeTool.draw;

  // ------------------------------------------------------------------ actions
  const finishDraw = useCallback(() => {
    if (!engine || !activeTool.draw) return;
    const pts = dedupe(draft);
    setDraft([]);
    if (activeTool.draw === "line") {
      if (pts.length < 2) return say("Draw at least two points along the street.");
      const line = turf.lineString(pts);
      const len = turf.length(line, { units: "meters" });
      const spots: LngLat[] = [];
      for (let d = 0; d <= len; d += 8) spots.push(turf.along(line, d, { units: "meters" }).geometry.coordinates as LngLat);
      const r = engine.addTrees(spots);
      say(`Planted ${r.planted} trees${r.skipped ? ` (${r.skipped} spots skipped: rooftop or no space)` : ""}.`);
      return bump();
    }
    if (pts.length < 3) return say("Click at least three corners.");
    if (tool === "park" || tool === "pond") {
      const r = engine.applyPolygon(pts, tool === "park" ? PARK_TARGET : POND_TARGET, { kind: tool, polygon: pts }, true);
      const extra = [
        r.removed ? `${r.removed} buildings removed` : "",
        r.heritageSkipped ? `${r.heritageSkipped} heritage cells protected` : "",
      ].filter(Boolean).join(", ");
      say(r.cells ? `${tool === "park" ? "Park" : "Pond"} added${extra ? ` (${extra})` : ""}.` : "Nothing changed: the area is inside a protected heritage zone.");
      return bump();
    }
    if (tool === "roofArea") {
      const n = engine.coolRoof(engine.buildingIdsInPolygon(pts));
      say(n ? `${n} roofs given a cool white coating.` : "No (new) roofs in that area.");
      return bump();
    }
    if (tool === "build") {
      const cover = engine.coverage(pts);
      const cells = [...cover.keys()];
      if (!cells.length) return say("The plot is outside the study area.");
      const baseAvg = cells.reduce((s, i) => s + engine.displayBase[i], 0) / cells.length;
      const q = [20, 40, 60, 80].map((p) => engine.percentile(p));
      const options = TEMPLATES.map((t) => {
        const s = engine.simulate(() => engine.applyPolygon(pts, t.target, { kind: "build", polygon: pts, height: t.height }, true), cells);
        const avg = baseAvg + s.meanChange;
        const grade = "ABCDE"[q.filter((v) => avg > v).length];
        return { id: t.id, name: t.name, note: t.note, avgTemp: avg, delta: s.meanChange, grade };
      });
      setBuildPlot({ polygon: pts, options });
    }
  }, [engine, activeTool, draft, tool]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" && drawing) finishDraw();
      if (e.key === "Escape") setDraft([]);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && engine?.canUndo) {
        engine.undo();
        bump();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawing, finishDraw, engine]);

  const onMapClick = (info: ClickInfo) => {
    if (!engine) return;
    const cell = toCell(engine.g, info.lngLat[0], info.lngLat[1]);
    if (activeTool.draw) {
      setDraft((d) => [...d, info.lngLat]);
      return;
    }
    if (tool === "inspect") {
      setSelected(cell >= 0 ? cell : null);
      setBuilding(info.buildingProps);
      return;
    }
    if (!engine.canEdit) return say("Editing needs the model file (run the pipeline).");
    if (tool === "tree") {
      const r = engine.addTrees([info.lngLat]);
      if (!r.planted) say("Can't plant there: it's a rooftop, water, or the spot is already full.");
      setSelected(cell >= 0 ? cell : null);
      bump();
    }
    if (tool === "roof") {
      if (!info.buildingId) return say("Click on a building.");
      if (engine.coolRoof([info.buildingId])) say("Roof painted white.");
      setSelected(cell >= 0 ? cell : null);
      bump();
    }
  };

  const applyBuild = (id: string) => {
    if (!engine || !buildPlot) return;
    const t = TEMPLATES.find((x) => x.id === id)!;
    const r = engine.applyPolygon(buildPlot.polygon, t.target, { kind: "build", polygon: buildPlot.polygon, height: t.height, label: t.name, template: t.id }, true);
    say(`${t.name} built${r.removed ? `, replacing ${r.removed} buildings` : ""}.`);
    setBuildPlot(null);
    bump();
  };

  // ---------------------------------------------------------------- planner
  const refreshScores = (f: Focus = focus) => {
    if (!engine?.canEdit) return null;
    const s = computeScores(engine, f);
    setScores(s);
    return s;
  };

  const changeFocus = (f: Focus) => {
    setFocus(f);
    refreshScores(f);
    setPlan(null);
    setOutcome(null);
    setView("priority");
  };

  const changeEffect = (id: string) => {
    if (!engine?.model || !setTreeEffect(engine.model, id)) return;
    setEffectId(id);
    engine.rebaseline();
    setSuggestions(computeSuggestions(engine));
    refreshScores();
    setPlan(null);
    setOutcome(null);
    bump();
  };

  const runPlan = () => {
    if (!engine) return;
    const s = refreshScores();
    if (!s) return;
    const p = makePlan(engine, s, budget);
    const spots = planSpots(engine, p);
    setPlan(p);
    setOutcome(engine.simulate(() => engine.addTrees(spots)));
    setView("priority");
  };

  const plantPlan = () => {
    if (!engine || !plan) return;
    const r = engine.addTrees(planSpots(engine, plan));
    say(`Planted ${r.planted.toLocaleString()} trees from the plan.`);
    setPlan(null);
    setOutcome(null);
    refreshScores();
    setView("change");
    bump();
  };

  const downloadPlan = () => {
    if (!engine || !plan || !scores) return;
    const blob = new Blob([JSON.stringify(planGeoJSON(engine, plan, scores))], { type: "application/geo+json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `ktm-tree-plan-${plan.trees}-trees.geojson`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const pickTool = (t: Tool) => {
    setTool(t);
    setDraft([]);
    setBuildPlot(null);
  };

  // ------------------------------------------------------------------ render
  return (
    <div className="app">
      {data && (
        <CityMap
          data={data}
          engine={engine}
          version={version}
          view={view}
          priority={scores?.priority ?? null}
          planCells={plan ? [...plan.alloc.keys()] : []}
          visible={visible}
          drawing={drawing}
          draft={draft}
          draftKind={activeTool.draw ?? null}
          selectedCell={selected}
          flyTo={flyTo}
          colorRange={colorRange}
          onClick={onMapClick}
          onDoubleClick={finishDraw}
        />
      )}

      <aside className="panel left">
        <h1>The Ktm City Planner</h1>
        <p className="muted small">{AREA.name} · summer heat</p>
        {status && <p className="warn small">{status}</p>}

        <h2>Tools</h2>
        <div className="tools">
          {TOOLS.map((t) => (
            <button
              key={t.id}
              className={`tool ${tool === t.id ? "active" : ""}`}
              onClick={() => pickTool(t.id)}
              disabled={t.id !== "inspect" && !engine?.canEdit}
              title={t.hint}
            >
              <span className="icon">{t.icon}</span>
              {t.label}
            </button>
          ))}
        </div>
        <p className="hint small">{activeTool.hint}</p>
        {drawing && (
          <div className="row">
            <button className="primary" onClick={finishDraw} disabled={draft.length < (activeTool.draw === "line" ? 2 : 3)}>
              Finish shape
            </button>
            <button onClick={() => setDraft([])} disabled={!draft.length}>Clear</button>
          </div>
        )}
        <div className="row">
          <button onClick={() => { engine?.undo(); bump(); }} disabled={!engine?.canUndo}>↶ Undo</button>
          <button onClick={() => { engine?.reset(); setBuildPlot(null); bump(); }} disabled={!engine?.canUndo}>Reset all</button>
        </div>

        <h2>View</h2>
        <div className="segmented">
          <button className={view === "temp" ? "active" : ""} onClick={() => setView("temp")}>Temperature</button>
          <button className={view === "change" ? "active" : ""} onClick={() => setView("change")}>Change</button>
          <button className={view === "priority" ? "active" : ""} onClick={() => setView("priority")} disabled={!scores}>Priority</button>
        </div>
        {engine?.hasHeat && <Legend view={view} range={colorRange} />}

        <h2>Layers</h2>
        {(Object.keys(LAYER_LABELS) as LayerKey[]).map((k) => (
          <label key={k} className="toggle">
            <input type="checkbox" checked={visible[k]} onChange={(e) => setVisible({ ...visible, [k]: e.target.checked })} />
            {LAYER_LABELS[k]}
          </label>
        ))}
        {engine && <Honesty engine={engine} />}
        <p className="muted small">Map data © OpenStreetMap contributors · Landsat (USGS/NASA) · Sentinel-2 (ESA) · ESA WorldCover · WorldPop</p>
      </aside>

      <aside className="panel right">
        {buildPlot && <NewConstruction options={buildPlot.options} onApply={applyBuild} onCancel={() => setBuildPlot(null)} />}
        {engine && selected !== null && <Inspector engine={engine} cell={selected} building={building} />}
        {engine && <Results engine={engine} />}
        {engine?.canEdit && (
          <Planner
            engine={engine}
            focus={focus}
            onFocus={changeFocus}
            budget={budget}
            onBudget={(n) => { setBudget(n); setPlan(null); setOutcome(null); }}
            effectId={effectId}
            onEffect={changeEffect}
            plan={plan}
            outcome={outcome}
            onPlan={runPlan}
            onPlant={plantPlan}
            onDownload={downloadPlan}
            onFly={(s) => { setFlyTo([...s.center] as LngLat); setSelected(s.cells[0]); setBuilding(undefined); }}
          />
        )}
        {engine && suggestions.length > 0 && (
          <Suggestions
            items={suggestions}
            onFly={(s) => { setFlyTo([...s.center] as LngLat); setSelected(s.cell); setBuilding(undefined); }}
            onApply={(s, o) => {
              o.apply();
              setFlyTo([...s.center] as LngLat);
              setSelected(s.cell);
              setBuilding(undefined);
              say(`${o.title}: applied.`);
              bump();
            }}
          />
        )}
      </aside>

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

function dedupe(pts: LngLat[]): LngLat[] {
  return pts.filter((p, i) => i === 0 || Math.abs(p[0] - pts[i - 1][0]) > 1e-7 || Math.abs(p[1] - pts[i - 1][1]) > 1e-7);
}
