import type { Engine } from "../engine/engine";
import { contributions } from "../engine/model";
import type { Suggestion, SuggestionOption } from "../engine/suggestions";
import { FOCUS, Focus, Plan, Site } from "../engine/planner";
import { cssGradient } from "../map/colors";

const fmt = (v: number, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : "—");
const signed = (v: number, d = 2) => (Number.isFinite(v) ? `${v > 0 ? "+" : v < 0 ? "−" : "±"}${Math.abs(v).toFixed(d)}` : "—");
const pct = (v: number | undefined) => (v === undefined || !Number.isFinite(v) ? "—" : `${Math.round(v * 100)}%`);

export function Legend({ view, range }: { view: "temp" | "change" | "priority"; range: [number, number] }) {
  if (view === "priority") {
    return (
      <div className="legend">
        <div className="legend-title">Tree-planting priority (cooling × people × space)</div>
        <div className="legend-bar" style={{ background: cssGradient("priority") }} />
        <div className="legend-ticks"><span>low</span><span /><span>highest</span></div>
      </div>
    );
  }
  return (
    <div
      className="legend"
      title="Land surface temperature from Landsat: how hot roofs, roads and ground get on a clear summer morning. Not the air temperature people feel, which varies much less."
    >
      <div className="legend-title">
        {view === "temp" ? "Summer surface temperature (°C) · not air temperature" : "Estimated change in surface temperature (°C)"}
      </div>
      <div className="legend-bar" style={{ background: cssGradient(view === "temp" ? "heat" : "change") }} />
      <div className="legend-ticks">
        {view === "temp" ? (
          <>
            <span>{fmt(range[0])}</span>
            <span>{fmt((range[0] + range[1]) / 2)}</span>
            <span>{fmt(range[1])}</span>
          </>
        ) : (
          <>
            <span>−1.5 cooler</span>
            <span>0</span>
            <span>+1.5 hotter</span>
          </>
        )}
      </div>
    </div>
  );
}

export function Inspector({ engine, cell, building }: { engine: Engine; cell: number; building?: Record<string, unknown> }) {
  const L = engine.L;
  const obs = engine.lst[cell];
  const now = engine.display[cell];
  const delta = now - engine.displayBase[cell];
  const parts = engine.model ? contributions(engine.model, L, cell).filter((c) => Math.abs(c.value) >= 0.05) : [];
  const warm = parts.filter((c) => c.value > 0).sort((a, b) => b.value - a.value).slice(0, 3);
  const cool = parts.filter((c) => c.value < 0).sort((a, b) => a.value - b.value).slice(0, 3);
  return (
    <section className="card">
      <h3>This spot (30 m × 30 m)</h3>
      {building && (
        <p className="small">
          🏠 <strong>{String(building.name ?? "Building")}</strong> · {String(building.building ?? "")} ·{" "}
          {String(building.height_m ?? "?")} m tall
        </p>
      )}
      <div className="stat-row">
        <div className="stat"><span className="big">{fmt(obs)}°C</span><span className="muted small">satellite (summer)</span></div>
        <div className="stat"><span className="big">{fmt(now)}°C</span><span className="muted small">with your changes</span></div>
        <div className="stat"><span className={`big ${delta < -0.01 ? "cool" : delta > 0.01 ? "hot" : ""}`}>{signed(delta)}</span><span className="muted small">change</span></div>
      </div>
      <table className="mini">
        <tbody>
          <tr><td>Tree cover</td><td>{pct(L.tree_frac[cell])}</td><td>Roofs</td><td>{pct(L.bldg_cover[cell])}</td></tr>
          <tr><td>Grass/shrub</td><td>{pct(L.green_low_frac[cell])}</td><td>Built-up</td><td>{pct(L.built_frac[cell])}</td></tr>
          <tr><td>Water</td><td>{pct(L.water_frac[cell])}</td><td>Roads</td><td>{pct(L.road_frac[cell])}</td></tr>
          <tr><td>To water</td><td>{fmt(L.dist_water_m[cell], 0)} m</td><td>Brightness</td><td>{fmt(L.albedo[cell], 2)}</td></tr>
        </tbody>
      </table>
      {engine.model && (
        <div className="why">
          <div><strong className="hot">Makes it hotter:</strong> {warm.map((c) => `${c.label} (${signed(c.value, 1)})`).join(", ") || "—"}</div>
          <div><strong className="cool">Keeps it cooler:</strong> {cool.map((c) => `${c.label} (${signed(c.value, 1)})`).join(", ") || "—"}</div>
          <div className="muted small">Compared with the area average, from the model.</div>
        </div>
      )}
    </section>
  );
}

export function Results({ engine }: { engine: Engine }) {
  const s = engine.changeStats();
  const shapes = engine.shapes;
  const count = (k: string) => shapes.filter((x) => x.kind === k).length;
  const nothing = !engine.trees.length && !engine.coolRoofs.size && !shapes.length;
  return (
    <section className="card">
      <h3>Your plan</h3>
      {nothing ? (
        <p className="muted small">Pick a tool and start planting, or try a suggestion below.</p>
      ) : (
        <>
          <div className="stat-row">
            <div className="stat"><span className="big cool">{signed(s.meanChange)}</span><span className="muted small">avg where changed</span></div>
            <div className="stat"><span className="big cool">{signed(s.strongest)}</span><span className="muted small">strongest spot</span></div>
            <div className="stat"><span className="big">{s.cellsChanged}</span><span className="muted small">cells affected</span></div>
          </div>
          <p className="small">
            🌳 {engine.trees.length} trees · ⬜ {engine.coolRoofs.size} cool roofs · 🌿 {count("park")} parks · 💧 {count("pond")} ponds ·
            🏗 {count("build")} new blocks
          </p>
          <p className="muted small">Whole-area average change: {signed(s.areaMeanChange, 3)} °C</p>
        </>
      )}
    </section>
  );
}

export function Suggestions({ items, onFly, onApply }: {
  items: Suggestion[];
  onFly: (s: Suggestion) => void;
  onApply: (s: Suggestion, o: SuggestionOption) => void;
}) {
  return (
    <section className="card">
      <h3>Where to act first</h3>
      <p className="muted small">
        Hottest places where people live and walk. °C = estimated average change over the ~200 m around the spot.
      </p>
      <ol className="suggestions">
        {items.map((s) => (
          <li key={s.id}>
            <div className="s-head">
              <span className="muted small">{s.reason}</span>
              <button onClick={() => onFly(s)}>Fly to</button>
            </div>
            {s.options.map((o, k) => (
              <div key={o.kind} className="s-option">
                <span>{k === 0 && "★ "}{o.title}</span>
                <span className={o.delta < -0.005 ? "cool" : "muted"}>{signed(o.delta)} °C</span>
                <button className={k === 0 ? "primary" : ""} onClick={() => onApply(s, o)}>Apply</button>
              </div>
            ))}
          </li>
        ))}
      </ol>
    </section>
  );
}

export function Planner(props: {
  engine: Engine;
  focus: Focus;
  onFocus: (f: Focus) => void;
  budget: number;
  onBudget: (n: number) => void;
  effectId: string;
  onEffect: (id: string) => void;
  plan: Plan | null;
  outcome: { meanChange: number; strongest: number; cellsChanged: number } | null;
  onPlan: () => void;
  onPlant: () => void;
  onDownload: () => void;
  onFly: (s: Site) => void;
}) {
  const { engine, plan } = props;
  const cal = engine.model?.tree_calibration;
  return (
    <section className="card planner">
      <h3>🌳 Tree planting plan</h3>
      <p className="muted small">
        Finds where trees fit and would cool the most people on the hottest streets. Switch the map to{" "}
        <strong>Priority</strong> to see every spot.
      </p>
      <div className="field">
        <span className="small muted">Who to prioritise</span>
        <div className="segmented small-seg">
          {(Object.keys(FOCUS) as Focus[]).map((f) => (
            <button key={f} className={props.focus === f ? "active" : ""} onClick={() => props.onFocus(f)}>
              {FOCUS[f].label}
            </button>
          ))}
        </div>
      </div>
      <label className="field">
        <span className="small muted">How many trees: <strong>{props.budget.toLocaleString()}</strong></span>
        <input type="range" min={100} max={5000} step={100} value={props.budget} onChange={(e) => props.onBudget(Number(e.target.value))} />
      </label>
      {cal && (
        <label className="field">
          <span className="small muted">Tree cooling assumption</span>
          <select value={props.effectId} onChange={(e) => props.onEffect(e.target.value)}>
            {cal.options.map((o) => (
              <option key={o.id} value={o.id}>{o.label}: {o.c_per_10pp.toFixed(2)} °C per +10% canopy</option>
            ))}
          </select>
        </label>
      )}
      <div className="row">
        <button className="primary" onClick={props.onPlan}>Plan {props.budget.toLocaleString()} trees</button>
        {plan && <button onClick={props.onPlant}>Plant them</button>}
        {plan && <button onClick={props.onDownload}>⬇ GeoJSON</button>}
      </div>
      {plan && (
        <>
          <div className="stat-row">
            <div className="stat"><span className="big">{plan.trees.toLocaleString()}</span><span className="muted small">trees placed</span></div>
            <div className="stat"><span className="big hot">{fmt(plan.plantedHeat)}°</span><span className="muted small">where planted (area {fmt(plan.areaHeat)}°)</span></div>
            <div className="stat"><span className="big">{Math.round(plan.shareNearVulnerable * 100)}%</span><span className="muted small">within 75 m of schools/clinics (area {Math.round(plan.areaShareNearVulnerable * 100)}%)</span></div>
          </div>
          {props.outcome && (
            <p className="small">
              Estimated effect: <strong className="cool">{signed(props.outcome.meanChange)} °C</strong> on average over{" "}
              {props.outcome.cellsChanged.toLocaleString()} cells, up to <strong className="cool">{signed(props.outcome.strongest)} °C</strong>{" "}
              (summer surface temperature).
            </p>
          )}
          {plan.trees < props.budget && (
            <p className="small warn">Only {plan.trees.toLocaleString()} trees fit in useful spots in this area.</p>
          )}
          <ol className="sites">
            {plan.sites.slice(0, 8).map((s, k) => (
              <li key={k}>
                <span><strong>{s.trees}</strong> trees · {fmt(s.heat)} °C{s.vulnerableNear > 0 ? " · 🏫 near school/clinic" : ""}{s.residents > 30 ? ` · ~${Math.round(s.residents)} residents` : ""}</span>
                <button onClick={() => props.onFly(s)}>Fly to</button>
              </li>
            ))}
          </ol>
          {plan.sites.length > 8 && <p className="muted small">+ {plan.sites.length - 8} more sites (see the map or download).</p>}
        </>
      )}
    </section>
  );
}

export type BuildOption ={ id: string; name: string; note: string; avgTemp: number; delta: number; grade: string };

export function NewConstruction({ options, onApply, onCancel }: { options: BuildOption[]; onApply: (id: string) => void; onCancel: () => void }) {
  return (
    <section className="card">
      <h3>New construction: compare layouts</h3>
      <p className="muted small">Average estimated summer surface temperature over your plot.</p>
      <table className="compare">
        <thead><tr><th>Layout</th><th>°C</th><th>Grade</th><th /></tr></thead>
        <tbody>
          {options.map((o) => (
            <tr key={o.id}>
              <td><strong>{o.name}</strong><div className="muted small">{o.note}</div></td>
              <td>{fmt(o.avgTemp)}<div className="muted small">{signed(o.delta)}</div></td>
              <td><span className={`grade g${o.grade}`}>{o.grade}</span></td>
              <td><button className="primary" onClick={() => onApply(o.id)}>Build</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="small tips">
        <li>Keep ≥ 20% of the plot under tree canopy, with trees on the south and west sides.</li>
        <li>Light-coloured or white roofs; avoid dark sheet roofs.</li>
        <li>Courtyards (chowk) and gaps between blocks let air move and give shade.</li>
        <li>Permeable paving for parking; keep or restore any pond or stone spout.</li>
      </ul>
      <button onClick={onCancel}>Cancel</button>
    </section>
  );
}

export function Honesty({ engine, open = false }: { engine: Engine; open?: boolean }) {
  const m = engine.model;
  return (
    <details className="honesty" open={open}>
      <summary>How accurate is this?</summary>
      <p className="small">
        Colours show <strong>land surface temperature</strong> (how hot the ground and roofs get) from Landsat 8/9, median of
        clear March–June days 2019–2025 at about 10:30 am. It is not the air temperature you feel.
      </p>
      {m ? (
        <p className="small">
          Changes come from a statistical model trained on this area ({m.n_train.toLocaleString()} cells). Tested on areas it
          had not seen ({m.cv.method}), it is typically off by <strong>±{m.cv.mae_c.toFixed(1)} °C</strong> per cell
          (R² = {m.cv.r2.toFixed(2)}). The map starts from the real satellite value; only the <em>change</em> is modelled.
          Treat results as a way to rank options, not a final engineering answer.
        </p>
      ) : (
        <p className="small warn">No model found yet: run the data pipeline (see README).</p>
      )}
      {m?.tree_calibration && (
        <p className="small">
          <strong>Trees</strong> come from a 1 m canopy map (Meta). We checked the model's tree cooling against what really
          happened: places that gained or lost trees between 2016 and 2025. Per +10% canopy on a ~90 m block, the model
          alone said {m.tree_calibration.options[0]?.c_per_10pp.toFixed(2)} °C, but the real change was{" "}
          {m.tree_calibration.options[2]?.c_per_10pp.toFixed(2) ?? "?"} °C. So by default we use{" "}
          <strong>{m.tree_calibration.options[1]?.c_per_10pp.toFixed(2)} °C</strong>, the smallest effect consistent with the
          real change. You can switch this in the planting plan; <em>where</em> it recommends planting stays the same.
        </p>
      )}
      {m && (
        <p className="small">
          <strong>Cool roofs</strong> are the exception: the satellite data can't tell bright roofs from hot bare ground, so
          we assume a coated roof's surface runs about <strong>8 °C cooler</strong> at the satellite's pass time. That is
          roughly a quarter of the 30–35 °C noon difference measured on US test roofs (Lawrence Berkeley National Laboratory),
          because Kathmandu roofs aren't black and the pass is mid-morning. Indoors, Ahmedabad measured about 1 °C.
        </p>
      )}
      <p className="small muted">
        Heritage outlines are approximate. Building heights: OpenStreetMap, then Google Open Buildings 2.5D, else 3 floors.
      </p>
    </details>
  );
}
