import { type Browser, expect, type Page, test } from "@playwright/test";
import { createRoomAndStart, ownGameMessages, type Player, register } from "./helpers.ts";

/**
 * Phase 5B: unsent choices (move confirmation, Batak bids, Okey rack arrangement) stay in the browser, can be
 * taken back, and are dropped when the table changes. Only the confirm button sends, and sends once.
 */
const PHONE = { width: 390, height: 844 };
const open: Player[] = [];
test.afterEach(async () => {
  for (const p of open.splice(0)) await p.context.close();
});

async function seated(browser: Browser, base: string, names: string[], gameId: string): Promise<Player[]> {
  const players: Player[] = [];
  for (const [i, name] of names.entries()) {
    const player = await register(browser, `${base}${i}`, name);
    players.push(player);
    open.push(player);
  }
  await createRoomAndStart(players, gameId);
  return players;
}

async function shot(page: Page, name: string): Promise<void> {
  if (!process.env.E2E_SHOTS) return;
  // Let move, flip and turn effects finish so the picture shows the resting state.
  await page.waitForTimeout(1_200);
  await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png` });
}

const version = async (p: Player) => (await ownGameMessages(p)).messages.at(-1)?.version ?? -1;
const square = (p: Player, name: string) => p.page.locator(`[data-testid="square"][data-square="${name}"]`);
const status = (p: Player) => p.page.getByTestId("game-status-text");

async function mover(players: Player[]): Promise<Player> {
  for (const p of players) await expect(p.page.getByTestId("turn-indicator")).not.toHaveText("");
  for (const p of players) {
    if ((await p.page.getByTestId("turn-indicator").textContent())?.trim() === "Sıra sende") return p;
  }
  throw new Error("nobody is to act");
}

async function click(p: Player, from: string, to: string): Promise<void> {
  await square(p, from).click();
  await square(p, to).click();
}

test("satranç: a previewed move can be cancelled, is dropped by a change, and is sent once", async ({ browser }) => {
  test.setTimeout(150_000);
  const players = await seated(browser, "cm", ["Ayşe", "Burak"], "satranc");
  const white = await mover(players);
  const black = players.find((p) => p !== white) as Player;
  for (const p of players) {
    await expect(p.page.getByTestId("confirm-moves")).not.toBeChecked();
    await p.page.getByTestId("confirm-moves").check();
  }
  await white.page.setViewportSize(PHONE);
  const before = await version(white);

  await click(white, "h2", "h4");
  await expect(square(white, "h4")).toHaveAttribute("data-preview", "to");
  await expect(square(white, "h4")).toHaveAttribute("data-piece", "");
  await expect(status(white)).toHaveText("Hamle hazır: h2–h4 — Gönder ya da Vazgeç");
  await expect(white.page.getByTestId("move-submit")).toBeInViewport();
  await expect(status(black)).toHaveText("Rakibin hamlesi bekleniyor");
  await shot(white.page, "5b-satranc-preview-phone");
  await white.page.getByTestId("move-cancel").press("Enter");
  await expect(square(white, "h4")).not.toHaveAttribute("data-preview");
  await expect(square(white, "h2")).toBeFocused();
  expect(await version(white)).toBe(before);

  // An authoritative change (the opponent's draw offer) drops the unsent move.
  await click(white, "h2", "h4");
  await black.page.getByRole("button", { name: "Beraberlik teklif et" }).click();
  await black.page.getByRole("button", { name: "Teklif et" }).click();
  await expect(white.page.getByTestId("draw-offer")).toBeVisible();
  await expect(white.page.getByTestId("move-submit")).toHaveCount(0);
  await white.page.getByRole("button", { name: "Reddet" }).click();
  await expect(white.page.getByTestId("draw-offer")).toHaveCount(0);

  // So does a reload; the preference survives it.
  await click(white, "h2", "h4");
  await white.page.reload();
  await expect(white.page.getByTestId("confirm-moves")).toBeChecked();
  await expect(white.page.getByTestId("move-submit")).toHaveCount(0);
  await expect(square(white, "h2")).toHaveAttribute("data-piece", "P");

  // A double click on "Gönder" sends exactly one move.
  const atSend = await version(white);
  await click(white, "h2", "h4");
  await white.page.getByTestId("move-submit").dblclick();
  // Both browsers: the opponent's update can arrive before the sender's own.
  for (const p of players) await expect(square(p, "h4")).toHaveAttribute("data-piece", "P");
  expect(await version(white)).toBe(atSend + 1);
  await expect(status(white)).toHaveText("Turun tamamlandı — Rakibin hamlesi bekleniyor");
  await white.page.reload();
  await expect(status(white)).toHaveText("Rakibin hamlesi bekleniyor");

  // Promotion goes through the preview too.
  const send = async (p: Player, from: string, to: string, piece: string) => {
    await click(p, from, to);
    await p.page.getByTestId("move-submit").click();
    for (const other of players) await expect(square(other, to)).toHaveAttribute("data-piece", piece);
  };
  await send(black, "g7", "g5", "p");
  await send(white, "h4", "g5", "P");
  await send(black, "h7", "h6", "p");
  await send(white, "g5", "h6", "P");
  await send(black, "g8", "f6", "n");
  await send(white, "h6", "h7", "P");
  await send(black, "f6", "g8", "n");
  await click(white, "h7", "g8");
  await white.page.getByTestId("promote-q").click();
  await expect(square(white, "g8")).toHaveAttribute("data-preview", "to");
  await expect(square(black, "g8")).toHaveAttribute("data-piece", "n");
  await white.page.getByTestId("move-submit").click();
  await expect(square(black, "g8")).toHaveAttribute("data-piece", "Q");
});

test("dama: a forced capture sequence is previewed before sending; draw offers are confirmed", async ({ browser }) => {
  const players = await seated(browser, "dm", ["Ayşe", "Burak"], "dama");
  const white = await mover(players);
  const black = players.find((p) => p !== white) as Player;
  await white.page.getByTestId("confirm-moves").check();
  await click(white, "e3", "e4");
  await white.page.getByTestId("move-submit").click();
  await expect(square(black, "e4")).toHaveAttribute("data-piece", "w");
  await click(black, "e6", "e5");
  await expect(square(white, "e5")).toHaveAttribute("data-piece", "b");
  await expect(status(white)).toHaveText("Sıra sende — Taş almak zorunlu");

  await click(white, "e4", "e6");
  await expect(status(white)).toHaveText("Almaya devam et — sonraki kareyi seç");
  await square(white, "e8").click();
  await expect(square(white, "e5")).toHaveAttribute("aria-label", /alınacak/);
  await expect(square(white, "e7")).toHaveAttribute("aria-label", /alınacak/);
  await expect(status(white)).toHaveText("Hamle hazır: e4×e6×e8 (2 taş) — Gönder ya da Vazgeç");
  await expect(square(black, "e4")).toHaveAttribute("data-piece", "w");
  await shot(white.page, "5b-dama-capture-preview");
  await white.page.getByTestId("move-cancel").click();
  await expect(square(white, "e5")).not.toHaveAttribute("aria-label", /alınacak/);
  await click(white, "e4", "e6");
  await square(white, "e8").click();
  await white.page.getByTestId("move-submit").click();
  await expect(square(black, "e8")).toHaveAttribute("data-piece", "W");

  const before = await version(black);
  await black.page.getByTestId("dama-offer-draw").click();
  await expect(status(black)).toHaveText("Beraberlik teklifi gönderilsin mi?");
  await black.page.getByTestId("dama-cancel-draw").click();
  expect(await version(black)).toBe(before);
  await black.page.getByTestId("dama-offer-draw").click();
  await black.page.getByTestId("dama-confirm-draw").click();
  await expect(white.page.getByTestId("dama-accept-draw")).toBeVisible();
});

test("batak: a bid is chosen, changed and confirmed; nobody else learns of an unsent choice", async ({ browser }) => {
  const players = await seated(browser, "bt", ["Ayşe", "Burak", "Cem", "Deniz"], "ihaleli-batak");
  const bidder = await mover(players);
  const others = players.filter((p) => p !== bidder);
  const { page } = bidder;
  await page.setViewportSize(PHONE);
  const before = await version(bidder);
  const othersBefore = await Promise.all(others.map((p) => p.page.getByTestId("game-status").textContent()));

  await page.getByTestId("bid-8").click();
  await page.getByTestId("bid-9").click();
  await expect(page.getByTestId("bid-8")).toHaveAttribute("aria-pressed", "false");
  await expect(status(bidder)).toHaveText("9 ihale seçildi — Onayla ya da değiştir");
  await expect(page.getByTestId("batak-confirm")).toHaveText("Onayla: 9 ihale");
  await page.getByTestId("batak-confirm").scrollIntoViewIfNeeded();
  await shot(page, "5b-batak-bid-phone");
  expect(await version(bidder)).toBe(before);
  expect(await Promise.all(others.map((p) => p.page.getByTestId("game-status").textContent()))).toEqual(othersBefore);
  await page.getByTestId("batak-cancel").click();
  await expect(page.getByTestId("batak-confirm")).toHaveCount(0);

  await page.getByTestId("bid-6").click();
  await page.reload();
  await expect(page.getByTestId("auction-bar")).toBeVisible();
  await expect(page.getByTestId("batak-confirm")).toHaveCount(0);

  await page.getByTestId("bid-6").click();
  await page.getByTestId("batak-confirm").dblclick();
  for (const p of players) await expect(p.page.getByTestId("auction-bar")).toContainText("En yüksek ihale: 6");
  expect(await version(bidder)).toBe(before + 1);
});

test("101 okey: rack and groups can be undone locally; a discard is final", async ({ browser }) => {
  const players = await seated(browser, "ok", ["Ayşe", "Burak", "Cem", "Deniz"], "okey-101");
  const actor = await mover(players);
  const { page } = actor;
  await page.setViewportSize(PHONE);
  const rack = page.getByTestId("rack-tile");
  const shown = () => rack.evaluateAll((els) => els.map((e) => e.getAttribute("data-tile")));
  const undo = page.getByTestId("rack-undo");
  const groups = page.getByTestId("pending-group");
  // One live status region per board.
  await expect(page.getByTestId("game-status").locator('[role="status"]')).toHaveCount(1);
  await expect(page.getByTestId("game-status")).toHaveCount(1);
  const before = await version(actor);
  const dealt = await shown();
  await expect(undo).toBeDisabled();

  await page.getByTestId("sort-series").click();
  await page.getByTestId("sort-pairs").click();
  const sorted = await shown();
  await undo.click();
  await undo.click();
  expect(await shown()).toEqual(dealt);
  expect(sorted).not.toEqual(dealt);

  await rack.nth(0).click();
  await rack.nth(1).click();
  await page.getByTestId("make-group").click();
  await rack.nth(0).click();
  await page.getByTestId("make-group").click();
  await expect(groups).toHaveCount(2);
  await page.getByTestId("undo-group").click();
  await expect(groups).toHaveCount(1);
  await page.getByTestId("clear-groups").click();
  await expect(groups).toHaveCount(0);
  await undo.click();
  await expect(groups).toHaveCount(1);
  await undo.scrollIntoViewIfNeeded();
  await shot(page, "5b-okey-undo-phone");
  expect(await version(actor)).toBe(before);

  await page.getByTestId("clear-groups").click();
  const gone = await rack.first().getAttribute("data-tile");
  await rack.first().click();
  await page.getByTestId("discard-selected").click();
  await expect(page.locator(`[data-testid="rack-tile"][data-tile="${gone}"]`)).toHaveCount(0);
  while (await undo.isEnabled()) await undo.click();
  await expect(page.locator(`[data-testid="rack-tile"][data-tile="${gone}"]`)).toHaveCount(0);
  expect(await version(actor)).toBe(before + 1);
});
