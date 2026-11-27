import assert from "node:assert/strict";
import { test } from "node:test";
import { computeScores, makePlan } from "../src/engine/planner";
import { engine } from "./helpers";

test("a zero-tree budget plants nothing", async () => {
  const e = await engine();
  const plan = makePlan(e, computeScores(e, "balanced"), 0);
  assert.equal(plan.trees, 0);
  assert.equal(plan.alloc.size, 0);
});

test("a budget above total capacity plants exactly the capacity and never overfills a cell", async () => {
  const e = await engine();
  const s = computeScores(e, "balanced");
  let total = 0;
  for (let i = 0; i < e.n; i++) if (s.benefit[i] > 0) total += s.capacity[i];
  const plan = makePlan(e, s, total + 10_000);
  assert.equal(plan.trees, total);
  for (const [i, k] of plan.alloc) assert.ok(k <= s.capacity[i]);
});
