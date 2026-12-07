import type { FixtureView } from "@/components/fixture-table.tsx";

/** Shape check for the test-only fixture game's view; type-only import keeps the fixture table out of the room chunk. */
export function isFixtureView(view: unknown): view is FixtureView {
  if (typeof view !== "object" || view === null) return false;
  const v = view as Record<string, unknown>;
  return typeof v.phase === "string" && Array.isArray(v.handCounts) && Array.isArray(v.scores);
}
