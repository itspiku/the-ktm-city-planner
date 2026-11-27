import { useCallback, useEffect, useMemo, useState } from "react";
import * as turf from "@turf/turf";
import type { FeatureCollection } from "geojson";
import CityMap, { ClickInfo, GeoData, LayerKey } from "./map/CityMap";
import type { Theme } from "./map/theme";
import { AREA, DATA_URL, JSON_URL } from "./config";
import { Engine, LngLat, PARK_TARGET, POND_TARGET, TEMPLATES } from "./engine/engine";
import { loadGrid, toCell } from "./engine/grid";
import { loadModel } from "./engine/model";
import { computeSuggestions, Suggestion } from "./engine/suggestions";
import { computeScores, Focus, makePlan, Plan, planGeoJSON, planSpots, Scores } from "./engine/planner";
import { setTreeEffect } from "./engine/model";
import { BuildOption, Honesty, Inspector, Legend, NewConstruction, Planner, Results, Suggestions } from "./ui/Panels";

type SheetTab = "build" | "spot" | "trees" | "ideas" | "plan";
type Tool ="inspect" | "tree" | "treeRow" | "park" | "pond" | "roof" | "roofArea" | "build";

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
  terrain: "3D terrain & hill shading",
  landmarks: "Landmark temperatures",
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
    terrain: true, landmarks: true,
  });
  // Dark "heat mode" by default: the heat colours read strongest on a dark map.
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem("ktm-theme") as Theme) || "dark");
  useEffect(() => localStorage.setItem("ktm-theme", theme), [theme]);
  const [tool, setTool] = useState<Tool>("inspect");
  const [draft, setDraft] = useState<LngLat[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [building, setBuilding] = useState<Record<string, unknown> | undefined>();
  const [flyTo, setFlyTo] = useState<LngLat | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [buildPlot, setBuildPlot] = useState<{ polygon: LngLat[]; options: BuildOption[] } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  // Right sheet: which tab is open (null = folded so the map gets the space).
  const [tab, setTab] = useState<SheetTab | null>(null);
  const [popover, setPopover] = useState<"layers" | "about" | null>(null);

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

  // The Build tab only exists while a plot is being compared.
  useEffect(() => {
    if (tab === "build" && !buildPlot) setTab(null);
  }, [tab, buildPlot]);

  const activeTool = TOOLS.find((t) => t.id === tool)!;
  const edits = engine ? engine.trees.length + engine.coolRoofs.size + engine.shapes.length : 0;
  const sheetTabs: { id: SheetTab; icon: string; label: string; title: string; badge?: string }[] = [
    ...(buildPlot ? [{ id: "build" as const, icon: "🏗", label: "Build", title: "Compare layouts for your plot" }] : []),
    { id: "spot", icon: "📍", label: "Spot", title: "The spot you clicked" },
    { id: "trees", icon: "🌳", label: "Trees", title: "Tree planting plan" },
    { id: "ideas", icon: "💡", label: "Ideas", title: "Where to act first" },
    { id: "plan", icon: "📊", label: "Changes", title: "Your changes so far", badge: edits ? String(edits) : undefined },
  ];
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
      setTab("build");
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
      setTab("spot");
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
    <div className={`app theme-${theme}`}>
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
          theme={theme}
          onClick={onMapClick}
          onDoubleClick={finishDraw}
          onLandmark={(lngLat, cell) => {
            setFlyTo([...lngLat] as LngLat);
            setSelected(cell);
            setBuilding(undefined);
            setTab("spot");
          }}
        />
      )}

      {/* Top bar: title, view switch and legend in one slim strip. */}
      <header className="topbar">
        <div className="brand" title={`${AREA.name} · summer heat`}>
          <strong><span className="flame">🔥</span>The Ktm City Planner</strong>
        </div>
        <button
          className="theme-btn"
          onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          title={theme === "dark" ? "Switch to light map" : "Switch to dark heat mode"}
          aria-label="Toggle dark heat mode"
        >
          {theme === "dark" ? "☀" : "🌙"}
        </button>
        <div className="segmented compact">
          <button className={view === "temp" ? "active" : ""} onClick={() => setView("temp")}>Temperature</button>
          <button className={view === "change" ? "active" : ""} onClick={() => setView("change")}>Change</button>
          <button className={view === "priority" ? "active" : ""} onClick={() => setView("priority")} disabled={!scores}>Priority</button>
        </div>
        {engine?.hasHeat && <Legend view={view} range={colorRange} />}
      </header>
      {status && <p className="status warn small">{status}</p>}

      {/* Left: slim icon toolbar. */}
      <nav className="toolbar" aria-label="Tools">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            className={`tbtn ${tool === t.id ? "active" : ""}`}
            onClick={() => pickTool(t.id)}
            disabled={t.id !== "inspect" && !engine?.canEdit}
            title={`${t.label}: ${t.hint}`}
            aria-label={t.label}
          >
            <span className="icon">{t.icon}</span>
            <span className="tlabel">{t.label}</span>
          </button>
        ))}
        <hr />
        <button className="tbtn" onClick={() => { engine?.undo(); bump(); }} disabled={!engine?.canUndo} title="Undo (Ctrl+Z)" aria-label="Undo">
          <span className="icon">↶</span><span className="tlabel">Undo</span>
        </button>
        <button className="tbtn" onClick={() => { engine?.reset(); setBuildPlot(null); bump(); }} disabled={!engine?.canUndo} title="Reset all changes" aria-label="Reset all">
          <span className="icon">⟲</span><span className="tlabel">Reset</span>
        </button>
        <hr />
        <button className={`tbtn ${popover === "layers" ? "active" : ""}`} onClick={() => setPopover(popover === "layers" ? null : "layers")} title="Map layers" aria-label="Map layers">
          <span className="icon">🗂</span><span className="tlabel">Layers</span>
        </button>
        <button className={`tbtn ${popover === "about" ? "active" : ""}`} onClick={() => setPopover(popover === "about" ? null : "about")} title="How accurate is this?" aria-label="About the data">
          <span className="icon">ⓘ</span><span className="tlabel">About</span>
        </button>
      </nav>

      {popover && (
        <div className="popover">
          <button className="close" onClick={() => setPopover(null)} aria-label="Close">×</button>
          {popover === "layers" ? (
            <>
              <h3>Map layers</h3>
              {(Object.keys(LAYER_LABELS) as LayerKey[]).map((k) => (
                <label key={k} className="toggle">
                  <input type="checkbox" checked={visible[k]} onChange={(e) => setVisible({ ...visible, [k]: e.target.checked })} />
                  {LAYER_LABELS[k]}
                </label>
              ))}
            </>
          ) : (
            <>
              <h3>{AREA.name}</h3>
              {engine && <Honesty engine={engine} open />}
              <p className="muted small">
                Map data © OpenStreetMap contributors · Landsat (USGS/NASA) · Sentinel-2 (ESA) · ESA WorldCover · Meta canopy height · Google Dynamic World · Google Open Buildings 2.5D · SRTM (NASA) · WorldPop
              </p>
            </>
          )}
        </div>
      )}

      {/* Tool hint (and Finish / Clear while drawing) as a small pill at the bottom. */}
      {tool !== "inspect" && (
        <div className="hintbar">
          <span>{activeTool.icon} {activeTool.hint}</span>
          {drawing && (
            <>
              <button className="primary" onClick={finishDraw} disabled={draft.length < (activeTool.draw === "line" ? 2 : 3)}>Finish</button>
              <button onClick={() => setDraft([])} disabled={!draft.length}>Clear</button>
            </>
          )}
          <button onClick={() => pickTool("inspect")} title="Back to Inspect">Done</button>
        </div>
      )}

      {/* Right: one tabbed sheet; click the open tab again to fold it away. */}
      <aside className={`sheet ${tab ? "open" : ""}`}>
        <div className="tabs" role="tablist">
          {sheetTabs.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? "active" : ""} onClick={() => setTab(tab === t.id ? null : t.id)} title={t.title}>
              {t.icon} <span className="tab-label">{t.label}</span>
              {t.badge && <span className="badge">{t.badge}</span>}
            </button>
          ))}
          {tab && <button className="fold" onClick={() => setTab(null)} title="Fold away" aria-label="Fold panel">›</button>}
        </div>
        {tab && <div className="sheet-body">
        {tab === "build" && buildPlot && <NewConstruction options={buildPlot.options} onApply={applyBuild} onCancel={() => { setBuildPlot(null); setTab(null); }} />}
        {tab === "spot" && engine && selected !== null && <Inspector engine={engine} cell={selected} building={building} />}
        {tab === "spot" && selected === null && <p className="muted small">Click anywhere on the map to inspect a spot.</p>}
        {tab === "plan" && engine && <Results engine={engine} />}
        {tab === "trees" && engine?.canEdit && (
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
        {tab === "ideas" && engine && suggestions.length > 0 && (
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
        </div>}
      </aside>

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

function dedupe(pts: LngLat[]): LngLat[] {
  return pts.filter((p, i) => i === 0 || Math.abs(p[0] - pts[i - 1][0]) > 1e-7 || Math.abs(p[1] - pts[i - 1][1]) > 1e-7);
}
