/**
 * Test utilities for game implementations. Not for production code paths.
 */
export { SeededRng } from "./rng.ts";

/** Collects every primitive leaf of a JSON-like value. */
export function collectLeaves(value: unknown, out: unknown[] = []): unknown[] {
  if (Array.isArray(value)) for (const item of value) collectLeaves(item, out);
  else if (value !== null && typeof value === "object")
    for (const item of Object.values(value)) collectLeaves(item, out);
  else out.push(value);
  return out;
}

/** Recursively finds the paths of all keys named `key` in a JSON-like value. */
export function findKeyPaths(value: unknown, key: string, path = "$"): string[] {
  if (value === null || typeof value !== "object") return [];
  const hits: string[] = [];
  for (const [k, v] of Object.entries(value)) {
    const childPath = Array.isArray(value) ? `${path}[${k}]` : `${path}.${k}`;
    if (k === key) hits.push(childPath);
    hits.push(...findKeyPaths(v, key, childPath));
  }
  return hits;
}

export function assertJsonRoundTrip<T>(value: T): T {
  const copy = JSON.parse(JSON.stringify(value)) as T;
  if (JSON.stringify(copy) !== JSON.stringify(value)) throw new Error("value is not JSON-stable");
  return copy;
}
