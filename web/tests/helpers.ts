/** Shared setup for engine tests: loads the app's real grid and model from public/data (no buildings, for speed). */
import { readFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Engine } from "../src/engine/engine";
import { loadGrid } from "../src/engine/grid";
import { loadModel } from "../src/engine/model";

const DATA = resolve(dirname(fileURLToPath(import.meta.url)), "../public/data");
globalThis.fetch = (async (url: string | URL) =>
  new Response(readFileSync(resolve(DATA, basename(String(url)))))) as typeof fetch;

let cached: Engine | null = null;
export async function engine(): Promise<Engine> {
  if (!cached) cached = new Engine((await loadGrid("grid.json"))!, (await loadModel("model.json"))!, null);
  return cached;
}
