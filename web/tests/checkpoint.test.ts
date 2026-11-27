import assert from "node:assert/strict";
import { test } from "node:test";
import { cellCenter } from "../src/engine/grid";
import { engine } from "./helpers";

test("restore() returns the map to the checkpoint and the checkpoint stays reusable", async () => {
  const e = await engine();
  const cp = e.checkpoint();
  const before = e.display.slice();
  for (let k = 0; k < 2; k++) {
    e.addTrees([cellCenter(e.g, 5000), cellCenter(e.g, 5001)]);
    assert.notDeepEqual(e.display, before);
    e.restore(cp);
    assert.deepEqual(e.display, before);
    assert.equal(e.trees.length, 0);
    assert.equal(e.canUndo, false);
  }
});
