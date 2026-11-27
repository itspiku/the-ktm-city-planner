import assert from "node:assert/strict";
import { test } from "node:test";
import { computeScores, makePlan } from "../src/engine/planner";
import { engine } from "./helpers";

test("the same inputs always give the same plan", async () => {
  const e = await engine();
  const a = makePlan(e, computeScores(e, "balanced"), 1000);
  const b = makePlan(e, computeScores(e, "balanced"), 1000);
  assert.deepEqual([...a.alloc], [...b.alloc]);
});
