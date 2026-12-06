import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import OkeyBoard, { isOkeyView } from "../../../src/games/okey/board.tsx";

const names = ["Ayşe", "Burak", "Cem", "Deniz"];
const base = {
  variant: "okey",
  dealer: 1,
  turn: 0,
  phase: "draw",
  indicator: 5,
  okey: { color: 0, n: 7 },
  stockCount: 40,
  discards: [[], [], [], [22]],
  rackCounts: [15, 14, 14, 14],
  lastHand: null,
  handNumber: 1,
  points: [10, 10, 10, 10],
  startingPoints: 10,
  seat: 0,
  canTakeDiscard: false,
  rack: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 104],
};

function render(view: unknown): string {
  const message = { gameSessionId: "s", gameId: "okey", status: "ACTIVE", seat: 0, version: 1, view } as never;
  return renderToStaticMarkup(
    <OkeyBoard message={message} nameOf={(s) => names[s] ?? "?"} onAction={() => {}} pending={false} />,
  );
}

describe("Okey board", () => {
  test("narrows only okey projections", () => {
    expect(isOkeyView(base)).toBe(true);
    expect(isOkeyView({ ...base, variant: "tavla" })).toBe(false);
  });

  test("draws one player plate and one discard pile per seat, and every rack tile", () => {
    const html = render(base);
    expect(html.match(/data-testid="seat-info"/g)?.length).toBe(4);
    expect(html.match(/data-testid="discard-pile"/g)?.length).toBe(4);
    expect(html.match(/data-testid="rack-tile"/g)?.length).toBe(15);
  });

  test("the previous seat's pile, on the viewer's right, is the side-draw target", () => {
    const html = render({ ...base, canTakeDiscard: true });
    expect(html).toMatch(/<button[^>]*data-testid="draw-discard"[^>]*data-legal="true"/);
    expect(html).not.toMatch(/<button[^>]*data-testid="draw-discard"[^>]*disabled/);
    expect(html).toContain("Sahte okey");
    expect(html).not.toContain(">SAHTE<span");
  });
});
