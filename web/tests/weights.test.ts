import assert from "node:assert/strict";
import { test } from "node:test";
import { cellWeights } from "../src/engine/planner";
import { engine } from "./helpers";

const pct = (a: Float32Array, p: number) => {
  const v = Array.from(a).filter(Number.isFinite).sort((x, y) => x - y);
  return v[Math.round((p / 100) * (v.length - 1))];
};

test("ramp weights are never negative and are zero at or below the 20th percentile", async () => {
  const e = await engine();
  const { w } = cellWeights(e, "balanced");
  const p20 = pct(e.displayBase, 20);
  for (let i = 0; i < e.n; i++) {
    assert.ok(w[i] >= 0);
    if (e.displayBase[i] <= p20) assert.equal(w[i], 0);
  }
});

test("p75 weights count only cells hotter than the 75th percentile", async () => {
  const e = await engine();
  const { w } = cellWeights(e, "balanced", { heat: "p75" });
  const p75 = pct(e.displayBase, 75);
  for (let i = 0; i < e.n; i++) assert.equal(w[i] > 0, e.displayBase[i] > p75);
});
