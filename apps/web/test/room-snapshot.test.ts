import { describe, expect, test } from "bun:test";
import type { RoomSnapshot } from "@magdurlar/shared";
import { isOlderSnapshot } from "../src/lib/room-snapshot.ts";

const snap = (version: number, serverNow?: number) =>
  ({ id: "r", version, ...(serverNow === undefined ? {} : { serverNow }) }) as RoomSnapshot;

describe("room snapshot ordering", () => {
  test("the higher version wins, then the later server time", () => {
    expect(isOlderSnapshot(snap(1, 900), snap(2, 100))).toBe(true);
    expect(isOlderSnapshot(snap(3, 100), snap(2, 900))).toBe(false);
    expect(isOlderSnapshot(snap(2, 100), snap(2, 900))).toBe(true);
    expect(isOlderSnapshot(snap(2, 900), snap(2, 100))).toBe(false);
  });

  test("equal versions without a server time (older API) take the incoming one", () => {
    expect(isOlderSnapshot(snap(2), snap(2))).toBe(false);
  });
});
