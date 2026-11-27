import assert from "node:assert/strict";
import { test } from "node:test";
import { cellCenter } from "../src/engine/grid";
import { setTreeEffect } from "../src/engine/model";
import { engine } from "./helpers";

test("planting trees never makes any cell warmer", async () => {
  const e = await engine();
  const cp = e.checkpoint();
  e.addTrees([3000, 6000, 9000, 12000].map((i) => cellCenter(e.g, i)));
  for (let i = 0; i < e.n; i++) assert.ok(e.display[i] - e.displayBase[i] <= 1e-6);
  e.restore(cp);
});

test("a stronger tree-effect setting gives proportionally more cooling", async () => {
  const e = await engine();
  const cp = e.checkpoint();
  const cool = (opt: string) => {
    setTreeEffect(e.model!, opt);
    e.rebaseline();
    e.addTrees([cellCenter(e.g, 7000)]);
    let s = 0;
    for (let i = 0; i < e.n; i++) s += e.displayBase[i] - e.display[i];
    e.restore(cp);
    return s;
  };
  const opts = e.model!.tree_calibration!.options;
  const model = cool("model"), observed = cool("observed");
  setTreeEffect(e.model!, "consensus");
  e.rebaseline();
  assert.ok(observed > model && model > 0);
  const f = opts.find((o) => o.id === "observed")!.factor / opts.find((o) => o.id === "model")!.factor;
  // Only the tree coefficients scale; what the canopy replaces adds a small fixed part.
  assert.ok(observed / model > 0.8 * f && observed / model < 1.2 * f);
});
