import assert from "node:assert/strict";
import { test } from "node:test";
import { contributions, predict } from "../src/engine/model";
import { engine } from "./helpers";

test("feature contributions add up to the prediction", async () => {
  const e = await engine();
  const m = e.model!;
  for (const i of [100, 4000, 9000, 15000]) {
    const sum = contributions(m, e.L, i).reduce((s, c) => s + c.value, 0);
    assert.ok(Math.abs(m.intercept + sum - predict(m, e.L, i)) < 1e-6);
  }
});

test("predictions stay in a plausible summer surface-temperature range", async () => {
  const e = await engine();
  for (let i = 0; i < e.n; i += 97) {
    const p = predict(e.model!, e.L, i);
    assert.ok(p > 20 && p < 50, `cell ${i}: ${p}`);
  }
});
