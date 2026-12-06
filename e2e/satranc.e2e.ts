import { expect, type Page, test } from "@playwright/test";
import { createRoomAndStart, ownGameMessages, type Player, register, trafficOf } from "./helpers.ts";

/**
 * Two browsers play Satranç through the UI: a declined draw offer (with its confirm step), then
 * fool's mate. Chess has no hidden information, so the checks are private addressing of every
 * projection, both boards matching each pushed version, and no internal state fields on the wire.
 */

test.describe.configure({ mode: "serial" });

let a: Player;
let b: Player;

test.afterAll(async () => {
  await a?.context.close();
  await b?.context.close();
});

const square = (page: Page, name: string) => page.locator(`[data-testid="square"][data-square="${name}"]`);

async function move(page: Page, from: string, to: string): Promise<void> {
  await square(page, from).click();
  await expect(square(page, from)).toHaveAttribute("aria-pressed", "true");
  await square(page, to).click();
}

async function boardOf(page: Page): Promise<Record<string, string>> {
  const entries = await page
    .locator('[data-testid="square"]')
    .evaluateAll((els) => els.map((el) => [el.getAttribute("data-square") ?? "", el.getAttribute("data-piece") ?? ""]));
  return Object.fromEntries(entries);
}

test("two players play Satranç to checkmate with private, ordered projections", async ({ browser }) => {
  a = await register(browser, "sah", "Şahin");
  b = await register(browser, "vezir", "Vezire");
  await createRoomAndStart([a, b], "satranc");

  for (const p of [a, b]) await expect(p.page.getByTestId("chess-board")).toBeVisible();
  const aIsWhite = (await a.page.getByTestId("chess-board").getAttribute("data-orientation")) === "white";
  const white = aIsWhite ? a : b;
  const black = aIsWhite ? b : a;
  await expect(black.page.getByTestId("chess-board")).toHaveAttribute("data-orientation", "black");
  await expect(white.page.getByTestId("turn-indicator")).toHaveText("Sıra sende");
  await expect(black.page.getByTestId("turn-indicator")).toContainText("Sıra:");

  // Black cannot move out of turn: its squares are disabled.
  await expect(square(black.page, "e7")).toBeDisabled();

  // 1. f3 — reflected on the other board.
  await move(white.page, "f2", "f3");
  await expect(square(black.page, "f3")).toHaveAttribute("data-piece", "P");
  await expect(square(black.page, "f2")).toHaveAttribute("data-piece", "");
  await expect(black.page.getByTestId("turn-indicator")).toHaveText("Sıra sende");
  const afterFirst = await boardOf(black.page);

  // Black offers a draw (confirm step); White declines.
  await black.page.getByRole("button", { name: "Beraberlik teklif et" }).click();
  await black.page.getByRole("button", { name: "Teklif et" }).click();
  await expect(white.page.getByTestId("draw-offer")).toContainText("beraberlik teklif ediyor");
  await white.page.getByRole("button", { name: "Reddet" }).click();
  await expect(white.page.getByTestId("draw-offer")).toHaveCount(0);

  await move(black.page, "e7", "e5");
  await expect(square(white.page, "e5")).toHaveAttribute("data-piece", "p");
  await move(white.page, "g2", "g4");
  await expect(square(black.page, "g4")).toHaveAttribute("data-piece", "P");
  await move(black.page, "d8", "h4");

  // The room replaces the board with its own result panel once it returns to WAITING, so the checkmate
  // reason and final SAN are checked on the last received projection below.
  for (const p of [white, black]) {
    await expect(p.page.getByTestId("game-result")).toContainText(`Kazanan: ${black.displayName}`);
  }

  // Every projection was addressed to its own browser, with increasing versions.
  const mine = await ownGameMessages(white);
  const theirs = await ownGameMessages(black);
  expect(mine.seat).not.toBe(theirs.seat);

  // The projection of the version right after 1.f3 matches what the page showed at that point.
  const v1 = theirs.messages.find((m) => (m.view as { history: unknown[] }).history.length === 1);
  if (!v1) throw new Error("no projection for the version after 1.f3");
  const board = (v1.view as { board: (string | null)[] }).board;
  const files = "abcdefgh";
  for (let i = 0; i < 64; i++) expect(afterFirst[`${files[i % 8]}${Math.floor(i / 8) + 1}`]).toBe(board[i] ?? "");

  // Perfect information: the same version carries the same view for both seats (apart from the seat).
  for (const m of mine.messages) {
    const other = theirs.messages.find((t) => t.version === m.version);
    if (!other) continue;
    const { seat: _s1, ...ownView } = m.view as Record<string, unknown>;
    const { seat: _s2, ...otherView } = other.view as Record<string, unknown>;
    expect(ownView).toEqual(otherView);
  }
  for (const own of [mine, theirs]) {
    const last = own.messages.at(-1);
    expect(last?.status).toBe("COMPLETED");
    const lastView = last?.view as { result: { reason: string } | null; history: { san: string }[] };
    expect(lastView.result?.reason).toBe("checkmate");
    expect(lastView.history.at(-1)?.san).toBe("Qh4#");
  }

  // Internal state never reaches the wire.
  for (const p of [white, black]) {
    const traffic = (await trafficOf(p)).join("\n");
    for (const field of ['"positions"', '"halfmove"', '"castling"']) expect(traffic).not.toContain(field);
  }
});
