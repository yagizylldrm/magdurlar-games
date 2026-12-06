import { expect, test } from "@playwright/test";
import { createRoomAndStart, type Player, register } from "./helpers.ts";

/** Real gameplay on a short phone screen (390×520): the controls are reachable and a move goes through. */

test.describe.configure({ mode: "serial" });
const SMALL = { width: 390, height: 520 };
const players: Player[] = [];
test.afterAll(async () => {
  for (const p of players) await p.context.close();
});

async function actor(list: Player[]): Promise<Player> {
  for (const p of list) {
    if ((await p.page.getByTestId("turn-indicator").textContent())?.includes("Sıra sende")) return p;
  }
  throw new Error("nobody is to act");
}

test("Pişti at 390×520: select, see the confirm button with the hand, play", async ({ browser }) => {
  const pair: Player[] = [];
  for (const [base, name] of [
    ["sm_a", "Ayşe"],
    ["sm_b", "Burak"],
  ] as const) {
    pair.push(await register(browser, base, name));
  }
  players.push(...pair);
  await createRoomAndStart(pair, "pisti");
  const me = await actor(pair);
  await me.page.setViewportSize(SMALL);
  const cards = me.page.getByTestId("hand-card");
  await cards.first().scrollIntoViewIfNeeded();
  await cards.first().click();
  const confirm = me.page.getByRole("button", { name: /^Oyna:/ });
  await expect(confirm).toBeVisible();
  // The selected card and its confirm button are on screen together.
  await expect(confirm).toBeInViewport();
  await expect(cards.first()).toBeInViewport();
  await confirm.click();
  await expect(cards).toHaveCount(3);
});

test("101 Okey at 390×520: rack tiles and the discard action are reachable together", async ({ browser }) => {
  const four: Player[] = [];
  for (const [base, name] of [
    ["sm101_a", "Ayşe"],
    ["sm101_b", "Burak"],
    ["sm101_c", "Cem"],
    ["sm101_d", "Deniz"],
  ] as const) {
    four.push(await register(browser, base, name));
  }
  players.push(...four);
  await createRoomAndStart(four, "okey-101");
  const me = await actor(four);
  await me.page.setViewportSize(SMALL);
  const tile = me.page.getByTestId("rack-tile").first();
  const code = await tile.getAttribute("data-tile");
  await tile.scrollIntoViewIfNeeded();
  await tile.click();
  const discard = me.page.getByTestId("discard-selected");
  await discard.scrollIntoViewIfNeeded();
  await expect(discard).toBeInViewport();
  await expect(me.page.getByTestId("rack")).toBeInViewport({ ratio: 0.3 });
  await discard.click();
  await expect(me.page.locator(`[data-testid="rack-tile"][data-tile="${code}"]`)).toHaveCount(0);
  await expect(me.page.locator(`[data-testid="discard-pile"] [data-tile="${code}"]`)).toBeVisible();
  // The meld panel is a disclosure on phones: collapsed until opened, and no horizontal scroll.
  const toggle = me.page.getByTestId("meld-toggle");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect(await me.page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});
