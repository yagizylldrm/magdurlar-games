import { describe, expect, test } from "bun:test";
import type { BatakPlayerView } from "@magdurlar/shared/games/batak";
import type { PistiView } from "@magdurlar/shared/games/pisti";
import { batakStatus, validChoice } from "../../src/games/batak/status.ts";
import { captureText, pistiStatus } from "../../src/games/pisti/status.ts";

const nameOf = (s: number) => ["Ayşe", "Burak", "Cem", "Deniz"][s] ?? "?";

const batak = (over: Partial<BatakPlayerView> = {}): BatakPlayerView =>
  ({
    phase: "bidding",
    turn: 0,
    minBid: 5,
    auction: { activeSeat: 0, highestBid: null, highestSeat: null, passed: [] },
    contract: null,
    trump: null,
    trick: [],
    lastTrick: null,
    seat: 0,
    hand: ["SA", "H2"],
    legalCards: ["SA"],
    ...over,
  }) as BatakPlayerView;

const status = (view: BatakPlayerView, me = 0, choice: Parameters<typeof batakStatus>[3]["choice"] = null) =>
  batakStatus(view, me, nameOf, { choice, card: null, trickWinner: null });

describe("batak choice", () => {
  test("is dropped when it is no longer legal", () => {
    expect(validChoice({ type: "bid", amount: 6 }, batak(), true)).toEqual({ type: "bid", amount: 6 });
    const raised = batak({ auction: { activeSeat: 0, highestBid: 6, highestSeat: 1, passed: [] } });
    expect(validChoice({ type: "bid", amount: 6 }, raised, true)).toBeNull();
    const forced = batak({ auction: { activeSeat: 0, highestBid: null, highestSeat: null, passed: [1, 2, 3] } });
    expect(validChoice({ type: "pass" }, forced, true)).toBeNull();
    expect(validChoice({ type: "pass" }, batak(), false)).toBeNull();
    expect(validChoice({ type: "trump", suit: "S" }, batak(), true)).toBeNull();
    expect(validChoice({ type: "trump", suit: "S" }, batak({ phase: "trump" }), true)).not.toBeNull();
  });
});

describe("batak status", () => {
  test("bidding, a chosen bid, trump, play and a finished trick", () => {
    expect(status(batak()).text).toBe("Sıra sende — İhale ver veya pas geç");
    expect(status(batak(), 0, { type: "bid", amount: 7 })).toMatchObject({
      kind: "confirm",
      text: "7 ihale seçildi — Onayla ya da değiştir",
    });
    expect(status(batak(), 0, { type: "pass" }).text).toBe("Pas seçildi — Onayla ya da değiştir");
    expect(status(batak(), 1)).toMatchObject({ kind: "opponent", text: "Ayşe ihale düşünüyor" });
    const trump = batak({ phase: "trump", contract: { seat: 0, bid: 7 } });
    expect(status(trump).text).toBe("İhaleyi aldın (7) — Koz seç");
    expect(status(trump, 1).text).toBe("Ayşe kozu seçiyor");
    const play = batak({ phase: "playing", trick: [{ seat: 3, card: "S2" }] });
    expect(status(play)).toMatchObject({ text: "Sıra sende — Kart oyna", detail: "Soluk kartlar şimdi oynanamaz." });
    const won = batakStatus(batak({ phase: "playing", turn: 2 }), 0, nameOf, {
      choice: null,
      card: null,
      trickWinner: 2,
    });
    expect(won.text).toBe("El tamamlandı — Cem aldı");
  });
});

const pisti = (over: Partial<PistiView> = {}): PistiView =>
  ({ phase: "playing", turn: 0, tableTop: "S2", lastCapture: null, ...over }) as PistiView;

describe("pişti status", () => {
  test("turn, selected card, new deal and captures", () => {
    const local = { card: null, dealt: false };
    expect(pistiStatus(pisti(), 0, nameOf, local).text).toBe("Sıra sende — Kart oyna");
    expect(pistiStatus(pisti(), 0, nameOf, { ...local, card: "Maça As" })).toMatchObject({
      kind: "confirm",
      text: "Maça As seçildi — Oyna ya da Vazgeç",
    });
    expect(pistiStatus(pisti(), 1, nameOf, { ...local, dealt: true }).text).toBe(
      "Yeni el dağıtıldı — Ayşe kart oynuyor",
    );
    const caught = pisti({ lastCapture: { seat: 1, pisti: 10 } as PistiView["lastCapture"] });
    expect(pistiStatus(caught, 0, nameOf, local).detail).toBeNull();
    // The same detail stays while a card is being chosen, so it is not announced again on cancel.
    for (const card of [null, "Maça As"]) {
      expect(pistiStatus(caught, 0, nameOf, { ...local, card, captured: true }).detail).toBe("Pişti! Burak +10");
    }
    expect(captureText({ seat: 1, pisti: 10 } as PistiView["lastCapture"], nameOf)).toBe("Pişti! Burak +10");
    expect(captureText({ seat: 1, pisti: 0 } as PistiView["lastCapture"], nameOf)).toBe("Burak yerdeki kartları aldı.");
  });
});
