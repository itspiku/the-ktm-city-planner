import assert from "node:assert/strict";
import { test } from "node:test";
import { cellCenter, toCell } from "../src/engine/grid";
import { engine } from "./helpers";

test("a cell's centre maps back to the same cell", async () => {
  const e = await engine();
  for (const i of [0, 1, e.g.cols, 7777, e.n - 1]) {
    const [lon, lat] = cellCenter(e.g, i);
    assert.equal(toCell(e.g, lon, lat), i);
  }
});

test("points outside the study area are not on the grid", async () => {
  const e = await engine();
  assert.equal(toCell(e.g, 85.0, 27.0), -1);
  assert.equal(toCell(e.g, 85.4, 27.8), -1);
});
