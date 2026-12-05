import { describe, expect, test } from "bun:test";
import {
  applyBid,
  auctionActiveSeat,
  createAuction,
  leaders,
  nextSeat,
  oppositePartners,
  rotation,
  teamMembers,
  teamTotals,
  validateBid,
} from "../src/index.ts";

describe("turn order", () => {
  test("rotates, reverses and skips", () => {
    expect(nextSeat(3, 4)).toBe(0);
    expect(nextSeat(0, 4, { direction: -1 })).toBe(3);
    expect(nextSeat(0, 4, { skip: (s) => s === 1 })).toBe(2);
    expect(() => nextSeat(0, 2, { skip: () => true })).toThrow();
    expect(rotation(2, 4)).toEqual([2, 3, 0, 1]);
  });
});

describe("teams and scoring", () => {
  test("partners sit opposite", () => {
    const teams = oppositePartners(4);
    expect(teams).toEqual([0, 1, 0, 1]);
    expect(teamMembers(teams, 1)).toEqual([1, 3]);
    expect(teamTotals([3, 1, 2, 5], teams)).toEqual({ 0: 5, 1: 6 });
    expect(() => oppositePartners(3)).toThrow();
  });

  test("leaders include ties", () => {
    expect(leaders({ 0: 3, 1: 5, 2: 5 })).toEqual([1, 2]);
    expect(leaders({})).toEqual([]);
  });
});

describe("auction", () => {
  test("highest bidder wins once everyone else passed", () => {
    const a = createAuction({ order: [0, 1, 2], minBid: 1, maxBid: 5 });
    expect(validateBid(a, 1, { type: "pass" }).ok).toBe(false);
    applyBid(a, 0, { type: "bid", amount: 2 });
    expect(validateBid(a, 1, { type: "bid", amount: 2 }).ok).toBe(false);
    applyBid(a, 1, { type: "bid", amount: 3 });
    applyBid(a, 2, { type: "pass" });
    expect(auctionActiveSeat(a)).toBe(0);
    applyBid(a, 0, { type: "pass" });
    expect(a.done).toBe(true);
    expect([a.highestSeat, a.highestBid]).toEqual([1, 3]);
    expect(validateBid(a, 1, { type: "pass" }).ok).toBe(false);
  });

  test("the last remaining seat must bid when nobody has", () => {
    const a = createAuction({ order: [0, 1], minBid: 1, maxBid: 3 });
    applyBid(a, 0, { type: "pass" });
    const check = validateBid(a, 1, { type: "pass" });
    expect(check.ok).toBe(false);
    applyBid(a, 1, { type: "bid", amount: 1 });
    expect(a.done).toBe(true);
    expect(a.highestSeat).toBe(1);
  });

  test("a maximum bid ends the auction immediately", () => {
    const a = createAuction({ order: [0, 1, 2], minBid: 1, maxBid: 3 });
    applyBid(a, 0, { type: "bid", amount: 3 });
    expect(a.done).toBe(true);
  });

  test("rejects out-of-range bids", () => {
    const a = createAuction({ order: [0, 1], minBid: 2, maxBid: 4 });
    expect(validateBid(a, 0, { type: "bid", amount: 1 }).ok).toBe(false);
    expect(validateBid(a, 0, { type: "bid", amount: 5 }).ok).toBe(false);
    expect(validateBid(a, 0, { type: "bid", amount: 2.5 }).ok).toBe(false);
  });
});
