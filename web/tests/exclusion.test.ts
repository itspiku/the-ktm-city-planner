import assert from "node:assert/strict";
import { test } from "node:test";
import { computeScores, makePlan } from "../src/engine/planner";
import { engine } from "./helpers";

test("no trees are planned in cells that are mostly water", async () => {
  const e = await engine();
  const s = computeScores(e, "balanced");
  for (let i = 0; i < e.n; i++) if (e.L.water_frac[i] > 0.5) assert.equal(s.capacity[i], 0);
  const plan = makePlan(e, s, 5000);
  for (const i of plan.alloc.keys()) assert.ok(e.L.water_frac[i] <= 0.5);
});

test("heritage cells get at most half the room of an identical non-heritage cell", async () => {
  const e = await engine();
  const her = [...Array(e.n).keys()].filter((i) => (e.L.heritage?.[i] ?? 0) > 0);
  assert.ok(her.length > 0, "test data should contain heritage cells");
  const withRule = computeScores(e, "balanced").capacity;
  const saved = e.L.heritage.slice();
  e.L.heritage.fill(0);
  const without = computeScores(e, "balanced").capacity;
  e.L.heritage.set(saved);
  for (const i of her) assert.equal(withRule[i], Math.floor(without[i] * 0.5));
});
