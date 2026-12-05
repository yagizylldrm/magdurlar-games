import { ALLOWED, type RuleCheck, reject } from "./types.ts";

// ---------------------------------------------------------------------------
// Turn order
// ---------------------------------------------------------------------------

/** Next seat in rotation (direction 1 = clockwise), skipping seats for which `skip` returns true. */
export function nextSeat(
  current: number,
  seatCount: number,
  options: { direction?: 1 | -1; skip?: (seat: number) => boolean } = {},
): number {
  const direction = options.direction ?? 1;
  for (let step = 1; step <= seatCount; step++) {
    const seat = (((current + direction * step) % seatCount) + seatCount) % seatCount;
    if (!options.skip?.(seat)) return seat;
  }
  throw new Error("no eligible seat");
}

/** Seats in play order starting at `first`. */
export function rotation(first: number, seatCount: number): number[] {
  return Array.from({ length: seatCount }, (_, i) => (first + i) % seatCount);
}

// ---------------------------------------------------------------------------
// Teams
// ---------------------------------------------------------------------------

/** Partners sit opposite each other: seats 0 & 2 are team 0, seats 1 & 3 are team 1. */
export function oppositePartners(seatCount: number): number[] {
  if (seatCount % 2 !== 0) throw new Error("partner teams need an even seat count");
  return Array.from({ length: seatCount }, (_, seat) => seat % 2);
}

export function teamMembers(teams: readonly (number | null)[], team: number): number[] {
  return teams.flatMap((t, seat) => (t === team ? [seat] : []));
}

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------

export function teamTotals(perSeat: readonly number[], teams: readonly (number | null)[]): Record<number, number> {
  const totals: Record<number, number> = {};
  perSeat.forEach((score, seat) => {
    const team = teams[seat];
    if (team === null || team === undefined) return;
    totals[team] = (totals[team] ?? 0) + score;
  });
  return totals;
}

/** Keys with the maximum value (ties included). */
export function leaders(scores: Record<number, number>): number[] {
  const entries = Object.entries(scores).map(([k, v]) => [Number(k), v] as const);
  if (entries.length === 0) return [];
  const best = Math.max(...entries.map(([, v]) => v));
  return entries.filter(([, v]) => v === best).map(([k]) => k);
}

export function toRecord(values: readonly number[]): Record<number, number> {
  return Object.fromEntries(values.map((v, i) => [i, v]));
}

// ---------------------------------------------------------------------------
// Bidding (auction)
// ---------------------------------------------------------------------------

/** Serializable auction: seats bid in order or pass; passing is final. */
export interface Auction {
  order: number[];
  /** Index into `order` of the seat to act. */
  cursor: number;
  passed: number[];
  highestBid: number | null;
  highestSeat: number | null;
  minBid: number;
  maxBid: number;
  done: boolean;
}

export type Bid = { type: "bid"; amount: number } | { type: "pass" };

export function createAuction(options: { order: number[]; minBid: number; maxBid: number }): Auction {
  if (options.order.length < 2) throw new Error("auction needs at least two seats");
  if (options.minBid > options.maxBid) throw new Error("minBid must not exceed maxBid");
  return {
    order: [...options.order],
    cursor: 0,
    passed: [],
    highestBid: null,
    highestSeat: null,
    minBid: options.minBid,
    maxBid: options.maxBid,
    done: false,
  };
}

export function auctionActiveSeat(auction: Auction): number | null {
  return auction.done ? null : (auction.order[auction.cursor] ?? null);
}

function remainingSeats(auction: Auction): number[] {
  return auction.order.filter((s) => !auction.passed.includes(s));
}

export function validateBid(auction: Auction, seat: number, bid: Bid): RuleCheck {
  if (auction.done) return reject("INVALID_STATE", "auction is over");
  if (auctionActiveSeat(auction) !== seat) return reject("NOT_YOUR_TURN", "not your turn to bid");
  if (bid.type === "pass") {
    // The last seat standing cannot pass when nobody has bid: someone must take the contract.
    if (auction.highestBid === null && remainingSeats(auction).length === 1) {
      return reject("ILLEGAL_ACTION", "the last bidder must bid");
    }
    return ALLOWED;
  }
  if (!Number.isInteger(bid.amount) || bid.amount < auction.minBid || bid.amount > auction.maxBid) {
    return reject("ILLEGAL_ACTION", "bid out of range");
  }
  if (auction.highestBid !== null && bid.amount <= auction.highestBid) return reject("ILLEGAL_ACTION", "bid too low");
  return ALLOWED;
}

/** Apply a validated bid (mutates and returns the auction). */
export function applyBid(auction: Auction, seat: number, bid: Bid): Auction {
  if (bid.type === "pass") auction.passed.push(seat);
  else {
    auction.highestBid = bid.amount;
    auction.highestSeat = seat;
  }
  const remaining = remainingSeats(auction);
  if (
    (auction.highestSeat !== null && remaining.length === 1 && remaining[0] === auction.highestSeat) ||
    auction.highestBid === auction.maxBid
  ) {
    auction.done = true;
    return auction;
  }
  // Advance to the next seat that has not passed.
  for (let step = 1; step <= auction.order.length; step++) {
    const index = (auction.cursor + step) % auction.order.length;
    const candidate = auction.order[index] as number;
    if (!auction.passed.includes(candidate)) {
      auction.cursor = index;
      break;
    }
  }
  return auction;
}
