import { execFileSync } from "node:child_process";
import { expect, type Page, test } from "@playwright/test";
import { createRoomAndStart, type Player, register } from "./helpers.ts";

/**
 * Regression for the CP3 review: an API restart (graceful SIGTERM) with authenticated tabs left open.
 * Without a page reload, both tabs must reconnect on their own, keep their seats and see the same game state,
 * and the game must remain playable. Needs the e2e stack's project name (set by e2e.sh as E2E_PROJECT).
 */

const project = process.env.E2E_PROJECT;
test.skip(!project, "needs the isolated e2e stack (E2E_PROJECT)");
test.describe.configure({ mode: "serial" });

let players: Player[] = [];
test.afterAll(async () => {
  for (const p of players) await p.context.close();
});

const version = async (page: Page) => Number(await page.getByTestId("pisti-board").getAttribute("data-version"));
const hand = async (page: Page) =>
  (
    await page
      .getByTestId("my-hand")
      .locator("[data-card]")
      .evaluateAll((els) => els.map((e) => e.getAttribute("data-card")))
  ).sort();

test("open tabs reconnect after an API restart, keep seats and game state", async ({ browser }) => {
  test.setTimeout(180_000);
  const a = await register(browser, "restart_a", "Yeniden Ayşe");
  const b = await register(browser, "restart_b", "Yeniden Burak");
  players = [a, b];
  const code = await createRoomAndStart(players, "pisti");
  for (const p of players) {
    await expect(p.page.getByTestId("pisti-board")).toBeVisible();
    // A marker that only survives while the document is not reloaded.
    await p.page.evaluate(() => {
      (window as unknown as { __noReload: boolean }).__noReload = true;
    });
  }
  const before = await Promise.all(
    players.map(async (p) => ({ version: await version(p.page), hand: await hand(p.page) })),
  );

  execFileSync("docker", ["restart", `${project}-api-1`], { stdio: "pipe" });

  for (const [i, p] of players.entries()) {
    await expect
      .poll(() => p.page.evaluate(() => (window as unknown as { __noReload?: boolean }).__noReload), {
        timeout: 90_000,
      })
      .toBe(true);
    await expect(p.page).toHaveURL(new RegExp(`/oda/${code}$`));
    await expect(p.page.getByTestId("pisti-board")).toBeVisible({ timeout: 90_000 });
    // Same state: the version never goes backwards, nothing was dealt again, the private hand is intact.
    await expect.poll(() => version(p.page), { timeout: 90_000 }).toBeGreaterThanOrEqual(before[i]?.version ?? 0);
    expect(await hand(p.page)).toEqual(before[i]?.hand);
  }
  // Seats survived: each browser is still online in the room and the game still takes moves.
  const actor = (await a.page.getByTestId("turn-indicator").textContent())?.includes("Sıra sende") ? a : b;
  const watcher = actor === a ? b : a;
  const v = await version(actor.page);
  const card = (await hand(actor.page))[0] as string;
  await actor.page.getByTestId("my-hand").locator(`[data-card="${card}"]`).click();
  await expect.poll(() => version(actor.page), { timeout: 30_000 }).toBeGreaterThan(v);
  await expect.poll(() => version(watcher.page), { timeout: 30_000 }).toBeGreaterThan(v);
  await expect(actor.page.getByTestId("my-hand").locator(`[data-card="${card}"]`)).toHaveCount(0);
});
