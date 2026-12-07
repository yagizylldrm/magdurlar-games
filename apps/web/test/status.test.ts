import { describe, expect, test } from "bun:test";
import type { GameStateMessage } from "@magdurlar/shared";
import { overlayStatus, type StatusEnv, type StatusLine } from "../src/games/common/status.ts";
import { deriveGameEvents, turnSeat, turnTransition } from "../src/lib/game-events.ts";
import { isSettled, markSynced } from "../src/lib/game-session.ts";
import { parsePrefs } from "../src/lib/prefs.ts";

const msg = (version: number, view: unknown, gameId = "pisti", gameSessionId = "s"): GameStateMessage =>
  ({ gameSessionId, gameId, version, status: "ACTIVE", seat: 0, view, outcome: null }) as unknown as GameStateMessage;

const env: StatusEnv = {
  me: 0,
  live: true,
  sending: false,
  connected: true,
  activeSeat: 1,
  online: () => true,
  nameOf: (s) => ["Ayşe", "Burak"][s] ?? "?",
  transition: null,
};
const base: StatusLine = { kind: "opponent", text: "Burak kart oynuyor" };

describe("status overlays", () => {
  test("priority: finished, offline, sending, confirm, absent player, completed turn", () => {
    const finished: StatusLine = { kind: "finished", text: "Oyun bitti" };
    const all = { ...env, connected: false, sending: true, online: () => false, transition: "completed" as const };
    expect(overlayStatus(finished, { ...all, live: false })).toEqual(finished);
    // An aborted game keeps the last position: its instruction must not survive.
    expect(overlayStatus({ kind: "mine", text: "Sıra sende" }, { ...env, live: false })).toEqual(finished);
    expect(overlayStatus(base, all).kind).toBe("offline");
    expect(overlayStatus(base, { ...all, connected: true })).toMatchObject({
      kind: "sending",
      text: "Gönderiliyor…",
      detail: base.text,
    });
    const confirm: StatusLine = { kind: "confirm", text: "Onayla" };
    expect(overlayStatus(confirm, { ...all, connected: true, sending: false })).toEqual(confirm);
    expect(overlayStatus(base, { ...all, connected: true, sending: false })).toMatchObject({
      kind: "peerOffline",
      text: "Burak bağlantısı koptu — dönmesi bekleniyor",
    });
    expect(overlayStatus(base, { ...env, transition: "completed" })).toMatchObject({
      kind: "completed",
      text: "Turun tamamlandı — Burak kart oynuyor",
    });
    expect(overlayStatus(base, env)).toEqual(base);
  });
});

describe("turn transitions", () => {
  const turn = (t: number) => ({ turn: t });
  test("only a clean next version reports gaining or completing a turn", () => {
    expect(turnTransition(msg(1, turn(1)), msg(2, turn(0)), 0)).toBe("gained");
    expect(turnTransition(msg(1, turn(0)), msg(2, turn(1)), 0)).toBe("completed");
    expect(turnTransition(msg(1, turn(1)), msg(2, turn(2)), 0)).toBeNull();
    expect(turnTransition(null, msg(2, turn(0)), 0)).toBeNull();
    expect(turnTransition(msg(1, turn(1)), msg(3, turn(0)), 0)).toBeNull();
    expect(turnTransition(msg(1, turn(1)), markSynced(msg(1, turn(1))), 0)).toBeNull();
    expect(turnTransition(msg(1, turn(0)), msg(2, turn(1)), null)).toBeNull();
  });
  test("colour turns map to seats", () => {
    expect(turnSeat({ turn: "w", white: 1 })).toBe(1);
    expect(turnSeat({ turn: "b", white: 1 })).toBe(0);
    expect(turnSeat({})).toBeNull();
  });
  test("a Batak bid is an event in the bidding phase", () => {
    const view = (highestBid: number) => ({ phase: "bidding", trump: null, lastTrick: null, auction: { highestBid } });
    const events = deriveGameEvents(msg(1, view(5), "esli-batak"), msg(2, view(6), "esli-batak"), 0);
    expect(events).toContainEqual({ type: "bid" });
  });
});

test("move confirmation is off unless chosen", () => {
  expect(parsePrefs(null).confirmMoves).toBe(false);
  expect(parsePrefs(JSON.stringify({ confirmMoves: "yes" })).confirmMoves).toBe(false);
  expect(parsePrefs(JSON.stringify({ confirmMoves: true })).confirmMoves).toBe(true);
});

test("controls wait for the projection that includes the acknowledged action", () => {
  const sent = { gameSessionId: "s", version: 4 };
  expect(isSettled(null, msg(3, {}))).toBe(true);
  expect(isSettled(sent, msg(3, {}))).toBe(false);
  expect(isSettled(sent, msg(4, {}))).toBe(true);
  expect(isSettled(sent, msg(1, {}, "pisti", "rematch"))).toBe(true);
});
