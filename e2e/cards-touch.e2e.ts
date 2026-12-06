import { expect, test } from "@playwright/test";
import { createRoomAndStart, type Player, register } from "./helpers.ts";

/**
 * On phones a card is selected first and played only by the confirm button: tapping the selected card
 * again deselects it, so a double tap can never commit a move.
 */

const players: Player[] = [];

test.afterAll(async () => {
  for (const p of players) await p.context.close();
});

test("phone: a card needs select then confirm; a second tap deselects instead of playing", async ({ browser }) => {
  for (const [base, name] of [
    ["touch_a", "Ayşe"],
    ["touch_b", "Burak"],
  ] as const) {
    players.push(await register(browser, base, name));
  }
  await createRoomAndStart(players, "pisti");
  let actor: Player | undefined;
  for (const p of players) {
    if ((await p.page.getByTestId("turn-indicator").textContent())?.includes("Sıra sende")) actor = p;
  }
  if (!actor) throw new Error("nobody is to act");
  const { page } = actor;
  await page.setViewportSize({ width: 360, height: 740 });

  const cards = page.getByTestId("hand-card");
  await expect(cards).toHaveCount(4);
  const first = cards.first();
  const code = await first.getAttribute("data-card");
  const confirm = page.getByRole("button", { name: /^Oyna:/ });

  await first.click();
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await expect(confirm).toBeVisible();

  // The second tap on the same card deselects; nothing is played.
  await first.click();
  await expect(first).not.toHaveAttribute("aria-pressed");
  await expect(confirm).toHaveCount(0);
  await expect(cards).toHaveCount(4);

  // Select again and confirm: exactly one card leaves the hand.
  await first.click();
  await confirm.click();
  await expect(cards).toHaveCount(3);
  await expect(page.locator(`[data-testid="hand-card"][data-card="${code}"]`)).toHaveCount(0);
  // The card lands on the pile, or (rank match or Vale, about one deal in five) it captures the pile and the table empties.
  const top = page.getByTestId("table-top");
  await expect.poll(async () => (await top.count()) === 0 || (await top.getAttribute("data-card")) === code).toBe(true);
});
