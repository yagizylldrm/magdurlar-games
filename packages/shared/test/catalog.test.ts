import { expect, test } from "bun:test";
import { allowedCapacities, GAME_CATALOG } from "../src/catalog.ts";

test("Pişti rooms can only have 2 or 4 seats", () => {
  const pisti = GAME_CATALOG.find((g) => g.id === "pisti");
  expect(pisti && allowedCapacities(pisti)).toEqual([2, 4]);
});

test("games without seatCounts allow the whole range", () => {
  expect(allowedCapacities({ minPlayers: 2, maxPlayers: 4 })).toEqual([2, 3, 4]);
});
