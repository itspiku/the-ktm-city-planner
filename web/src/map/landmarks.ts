import maplibregl, { Map as MLMap, Marker } from "maplibre-gl";
import type { Engine, LngLat } from "../engine/engine";
import { toCell } from "../engine/grid";
import { heatColor } from "./colors";

/** Places everyone in Kathmandu knows, chosen to tell the hot-vs-cool story at a glance. */
export const LANDMARKS: { id: string; name: string; lngLat: LngLat; note: string; minor?: boolean }[] = [
  { id: "swoyambhu", name: "Swoyambhu", lngLat: [85.2904, 27.7149], note: "Forested hill and stupa" },
  { id: "ranipokhari", name: "Rani Pokhari", lngLat: [85.3152, 27.7078], note: "Historic pond" },
  { id: "thamel", name: "Thamel", lngLat: [85.31, 27.715], note: "Dense tourist hub" },
  { id: "durbar", name: "Durbar Square", lngLat: [85.3068, 27.7046], note: "Heritage core (Basantapur)" },
  { id: "newroad", name: "New Road", lngLat: [85.3105, 27.7025], note: "Busy shopping street", minor: true },
  { id: "dharahara", name: "Dharahara", lngLat: [85.3124, 27.7006], note: "Landmark tower", minor: true },
  { id: "tundikhel", name: "Tundikhel", lngLat: [85.315, 27.702], note: "Open parade ground" },
  { id: "putalisadak", name: "Putalisadak", lngLat: [85.3215, 27.705], note: "Commercial district" },
];

type Pin = { marker: Marker; el: HTMLDivElement; dot: HTMLSpanElement; temp: HTMLSpanElement; delta: HTMLSpanElement; cell: number };

export class LandmarkPins {
  private pins: Pin[] = [];

  constructor(map: MLMap, engine: Engine, onClick: (lngLat: LngLat, cell: number) => void) {
    for (const l of LANDMARKS) {
      const cell = toCell(engine.g, l.lngLat[0], l.lngLat[1]);
      if (cell < 0) continue;
      const el = document.createElement("div");
      el.className = `lm${l.minor ? " minor" : ""}`;
      el.title = `${l.name}: ${l.note}. Click to inspect.`;
      el.innerHTML =
        `<div class="lm-pill"><span class="lm-dot"></span><span class="lm-name"></span>` +
        `<span class="lm-temp"></span><span class="lm-delta"></span></div><div class="lm-stem"></div><div class="lm-base"></div>`;
      (el.querySelector(".lm-name") as HTMLSpanElement).textContent = l.name;
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        onClick(l.lngLat, cell);
      });
      const marker = new maplibregl.Marker({ element: el, anchor: "bottom", opacityWhenCovered: "0.35" })
        .setLngLat(l.lngLat)
        .addTo(map);
      this.pins.push({
        marker,
        el,
        cell,
        dot: el.querySelector(".lm-dot") as HTMLSpanElement,
        temp: el.querySelector(".lm-temp") as HTMLSpanElement,
        delta: el.querySelector(".lm-delta") as HTMLSpanElement,
      });
    }
  }

  /** Refresh temperatures (current map, including the user's edits) and colours. */
  update(engine: Engine, range: [number, number], theme: "dark" | "light") {
    for (const p of this.pins) {
      const v = engine.display[p.cell];
      const d = v - engine.displayBase[p.cell];
      if (!Number.isFinite(v)) {
        p.temp.textContent = "–";
        continue;
      }
      const rgb = heatColor(v, range[0], range[1]);
      const c = rgb.map(Math.round).join(",");
      // Text needs contrast with the pill: lighten on dark, darken on light. The dot keeps the true colour.
      const t = rgb.map((x) => Math.round(theme === "dark" ? x + (255 - x) * 0.45 : x * 0.6)).join(",");
      p.dot.style.background = `rgb(${c})`;
      p.dot.style.color = `rgb(${c})`;
      p.temp.style.color = `rgb(${t})`;
      p.temp.textContent = `${v.toFixed(1)}°C`;
      p.delta.textContent = Math.abs(d) >= 0.05 ? `${d < 0 ? "−" : "+"}${Math.abs(d).toFixed(1)}°` : "";
      p.delta.classList.toggle("up", d > 0);
    }
  }

  setVisible(on: boolean) {
    for (const p of this.pins) p.el.style.display = on ? "" : "none";
  }

  destroy() {
    for (const p of this.pins) p.marker.remove();
    this.pins = [];
  }
}
