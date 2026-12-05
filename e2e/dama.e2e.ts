import { expect, type Page, test } from "@playwright/test";
import { createRoomAndStart, ownGameMessages, type Player, register } from "./helpers.ts";

/**
 * Türk Daması through the UI: two browsers, moves by mouse and keyboard, colour-based board orientation,
 * per-version comparison of each browser's projection with what its page showed, and resignation.
 */

test.describe.configure({ mode: "serial" });

let first: Player;
let second: Player;

test.afterAll(async () => {
  await first?.context.close();
  await second?.context.close();
});

interface Piece {
  color: "white" | "black";
  king: boolean;
}
interface DamaViewLike {
  white: number;
  turn: number;
  board: (Piece | null)[];
  lastMove: { path: number[]; captured: number[] } | null;
}

function squareName(index: number): string {
  return `${"abcdefgh"[index % 8]}${Math.floor(index / 8) + 1}`;
}

function squareIndex(name: string): number {
  return (Number(name[1]) - 1) * 8 + "abcdefgh".indexOf(name[0] as string);
}

function pieceCode(piece: Piece | null): string {
  if (!piece) return "";
  const code = piece.color === "white" ? "w" : "b";
  return piece.king ? code.toUpperCase() : code;
}

function square(player: Player, name: string) {
  return player.page.locator(`[data-testid="square"][data-square="${name}"]`);
}

/** The board as the page shows it: square name → piece code. */
async function domBoard(page: Page): Promise<Record<string, string>> {
  return page
    .getByTestId("square")
    .evaluateAll((els) =>
      Object.fromEntries(els.map((el) => [el.getAttribute("data-square") ?? "", el.getAttribute("data-piece") ?? ""])),
    );
}

function viewBoard(view: DamaViewLike): Record<string, string> {
  return Object.fromEntries(view.board.map((p, i) => [squareName(i), pieceCode(p)]));
}

async function expectPiece(players: Player[], name: string, code: string) {
  for (const p of players) await expect(square(p, name)).toHaveAttribute("data-piece", code);
}

test("two players play Türk Daması through the UI", async ({ browser }) => {
  first = await register(browser, "dama_a", "Ahmet");
  second = await register(browser, "dama_b", "Berrin");
  await createRoomAndStart([first, second], "dama");

  // White moves first; the rng chose the colours, so find White by the turn indicator.
  await expect(first.page.getByTestId("dama-board")).toBeVisible();
  await expect(second.page.getByTestId("dama-board")).toBeVisible();
  await expect(first.page.getByTestId("turn-indicator")).not.toHaveText("");
  const firstIsWhite = (await first.page.getByTestId("turn-indicator").textContent())?.trim() === "Sıra sende";
  const white = firstIsWhite ? first : second;
  const black = firstIsWhite ? second : first;
  await expect(white.page.getByTestId("turn-indicator")).toHaveText("Sıra sende");
  await expect(black.page.getByTestId("turn-indicator")).toHaveText(`Sıra: ${white.displayName}`);

  // Orientation follows the player's colour: own pieces at the bottom.
  await expect(white.page.getByTestId("square").first()).toHaveAttribute("data-square", "a8");
  await expect(black.page.getByTestId("square").first()).toHaveAttribute("data-square", "h1");
  await expect(white.page.locator('[data-testid="square"][data-piece="w"]')).toHaveCount(16);
  await expect(black.page.locator('[data-testid="square"][data-piece="b"]')).toHaveCount(16);

  // Black cannot select anything on White's turn.
  await square(black, "a6").click();
  await expect(black.page.locator('[data-testid="square"][data-target="true"]')).toHaveCount(0);

  // White e3–e4 by mouse: select, the legal targets light up, then step.
  await square(white, "e3").click();
  await expect(square(white, "e3")).toHaveAttribute("data-selected", "true");
  await expect(white.page.locator('[data-testid="square"][data-target="true"]')).toHaveCount(1);
  await expect(square(white, "e4")).toHaveAttribute("data-target", "true");
  await square(white, "e4").click();
  await expectPiece([white, black], "e4", "w");
  await expectPiece([white, black], "e3", "");

  // Black sees this version now (it cannot change until Black acts): remember what the page showed.
  await expect(black.page.getByTestId("turn-indicator")).toHaveText("Sıra sende");
  const blackDomAfterWhite = await domBoard(black.page);

  // Black e6–e5 by mouse, offering White a forced double capture.
  await square(black, "e6").click();
  await square(black, "e5").click();
  await expectPiece([white, black], "e5", "b");
  await expect(white.page.getByTestId("turn-indicator")).toHaveText("Sıra sende");
  await expect(white.page.getByTestId("dama-status")).toContainText("Taş almak zorunlu.");
  const whiteDomAfterBlack = await domBoard(white.page);

  // White e4×e6×e8 from the keyboard only, one landing square at a time; the man is crowned at the end.
  await square(white, "e4").focus();
  await white.page.keyboard.press("Enter");
  await expect(white.page.locator('[data-testid="square"][data-target="true"]')).toHaveCount(1);
  await square(white, "e6").focus();
  await white.page.keyboard.press("Enter");
  await expect(square(white, "e5")).toHaveAttribute("aria-label", /alınacak/);
  await expect(square(white, "e8")).toHaveAttribute("data-target", "true");
  await square(white, "e8").focus();
  await white.page.keyboard.press("Enter");
  await expectPiece([white, black], "e8", "W");
  for (const name of ["e5", "e7"]) {
    await expectPiece([white, black], name, "");
    for (const p of [white, black]) {
      await expect(square(p, name)).toHaveAttribute("data-captured", "true");
      // The visible cue, not just the hook: a red tint and a × marker.
      await expect(square(p, name)).toHaveClass(/bg-danger-500\/20/);
      await expect(square(p, name)).toContainText("×");
    }
  }
  await expect(black.page.getByTestId("turn-indicator")).toHaveText("Sıra sende");

  // Every projection each browser received was addressed to its own seat and user, in version order.
  const ownWhite = await ownGameMessages(white);
  const ownBlack = await ownGameMessages(black);
  expect(ownWhite.seat).not.toBe(ownBlack.seat);
  for (const [own, isWhite] of [
    [ownWhite, true],
    [ownBlack, false],
  ] as const) {
    for (const message of own.messages) {
      const view = message.view as DamaViewLike;
      expect(view.white === own.seat).toBe(isWhite);
      expect(JSON.stringify(message)).not.toContain('"ply"');
      expect(Object.keys(view)).toContain("legalMoves");
    }
  }

  // Compare specific versions with what each page showed at that version.
  const afterWhite = ownBlack.messages.find(
    (m) => (m.view as DamaViewLike).lastMove?.path.join(",") === [squareIndex("e3"), squareIndex("e4")].join(","),
  );
  expect(afterWhite, "Black received the version after e3–e4").toBeDefined();
  expect(viewBoard(afterWhite?.view as DamaViewLike)).toEqual(blackDomAfterWhite);
  const afterBlack = ownWhite.messages.find(
    (m) => (m.view as DamaViewLike).lastMove?.path.join(",") === [squareIndex("e6"), squareIndex("e5")].join(","),
  );
  expect(afterBlack, "White received the version after e6–e5").toBeDefined();
  expect(viewBoard(afterBlack?.view as DamaViewLike)).toEqual(whiteDomAfterBlack);
  expect((afterBlack?.version ?? 0) - (afterWhite?.version ?? 0)).toBe(1);

  // Black resigns (with a confirmation step); both browsers see White win.
  await black.page.getByTestId("dama-resign").click();
  await black.page.getByTestId("dama-confirm-resign").click();
  for (const p of [white, black]) {
    await expect(p.page.getByTestId("game-result")).toContainText(white.displayName);
  }
  const finalWhite = (await ownGameMessages(white)).messages.at(-1);
  expect(finalWhite?.status).toBe("COMPLETED");
  expect(finalWhite?.outcome).toMatchObject({ winnerSeats: [ownWhite.seat], reason: "resign" });
  const finalBlack = (await ownGameMessages(black)).messages.at(-1);
  expect(finalBlack?.version).toBe(finalWhite?.version);
});
