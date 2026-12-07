import { describe, expect, test } from "bun:test";
import type { DamaSpectatorView } from "@magdurlar/shared/games/dama";
import type { SatrancPublicView } from "@magdurlar/shared/games/satranc";
import { damaStatus } from "../../src/games/dama/status.ts";
import { satrancStatus } from "../../src/games/satranc/status.ts";

const nameOf = (s: number) => ["Ayşe", "Burak"][s] ?? "?";

const chess = (over: Partial<SatrancPublicView> = {}): SatrancPublicView => ({
  white: 0,
  fen: "",
  board: [],
  turn: "w",
  legalMoves: [{ from: "e2", to: "e4" }],
  check: false,
  history: [],
  lastMove: null,
  drawOffer: null,
  result: null,
  ...over,
});

describe("satranç status", () => {
  const line = (view: SatrancPublicView, me: number, preview: string | null = null) =>
    satrancStatus(view, me, nameOf, { preview, selected: null });
  test("turn, check, preview, draw offer and waiting", () => {
    expect(line(chess(), 0)).toMatchObject({ kind: "mine", text: "Sıra sende — Hamleni yap" });
    expect(line(chess({ check: true }), 0).text).toBe("Şah altındasın — Şahını koru");
    expect(line(chess(), 0, "e2–e4")).toMatchObject({
      kind: "confirm",
      text: "Hamle hazır: e2–e4 — Gönder ya da Vazgeç",
    });
    expect(line(chess(), 1)).toMatchObject({ kind: "opponent", text: "Rakibin hamlesi bekleniyor" });
    expect(line(chess({ drawOffer: 1 }), 0).text).toBe("Beraberlik teklifine yanıt ver");
    expect(line(chess({ drawOffer: 1 }), 1).text).toBe("Beraberlik teklifin yanıt bekliyor");
    expect(line(chess({ result: { winner: 0, reason: "resign" } as SatrancPublicView["result"] }), 0).kind).toBe(
      "finished",
    );
  });
});

const dama = (over: Partial<DamaSpectatorView> = {}): DamaSpectatorView =>
  ({
    white: 0,
    turn: 0,
    board: [],
    quietPlies: 0,
    legalMoves: [{ path: [8, 16], captures: 0 }],
    lastMove: null,
    drawOffer: null,
    result: null,
    ...over,
  }) as DamaSpectatorView;

describe("dama status", () => {
  const idle = { preview: null, steps: 0, confirmDraw: false };
  test("mandatory capture and an unfinished capture sequence", () => {
    const forced = dama({ legalMoves: [{ path: [8, 24, 40], captures: 2 }] as DamaSpectatorView["legalMoves"] });
    expect(damaStatus(forced, 0, nameOf, idle)).toMatchObject({
      kind: "mine",
      text: "Sıra sende — Taş almak zorunlu",
      detail: "En çok taş alan hamle zorunlu: 2 taş.",
    });
    expect(damaStatus(forced, 0, nameOf, { ...idle, steps: 2 }).text).toBe("Almaya devam et — sonraki kareyi seç");
  });
  test("preview, draw confirmation, last capture and waiting", () => {
    expect(damaStatus(dama(), 0, nameOf, { ...idle, preview: "a2–a3" }).kind).toBe("confirm");
    expect(damaStatus(dama(), 0, nameOf, { ...idle, confirmDraw: true })).toMatchObject({
      kind: "confirm",
      text: "Beraberlik teklifi gönderilsin mi?",
    });
    const after = dama({ turn: 1, lastMove: { path: [8, 24], captured: [16] } as DamaSpectatorView["lastMove"] });
    // A capture is only reported for the live step that made it, never again after a reload.
    expect(damaStatus(after, 1, nameOf, idle).detail).toBeNull();
    expect(damaStatus(after, 1, nameOf, { ...idle, captured: true }).detail).toBe("Ayşe 1 taş aldı.");
    expect(damaStatus(after, 0, nameOf, idle).kind).toBe("opponent");
  });
});
