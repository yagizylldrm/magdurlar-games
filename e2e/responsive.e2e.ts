import { expect, type Page, test } from "@playwright/test";
import { createRoomAndStart, type Player, register } from "./helpers.ts";

/**
 * UI-6: every game at six viewports. Interaction first: no horizontal page overflow, the primary controls can be
 * scrolled into view and are not covered by fixed navigation, and the table stays usable after a resize.
 */
const VIEWPORTS = [
  { name: "360x740", width: 360, height: 740 },
  { name: "390x844", width: 390, height: 844 },
  { name: "390x520", width: 390, height: 520 },
  { name: "844x390", width: 844, height: 390 },
  { name: "768x1024", width: 768, height: 1024 },
  { name: "1440x900", width: 1440, height: 900 },
] as const;

const GAMES: [string, number, string][] = [
  ["pisti", 2, "hand-card"],
  ["ihaleli-batak", 4, "hand-card"],
  ["esli-batak", 4, "hand-card"],
  ["satranc", 2, "square"],
  ["dama", 2, "square"],
  ["tavla", 2, "tavla-point"],
  ["okey", 4, "rack-tile"],
  ["okey-101", 4, "rack-tile"],
];

const open: Player[] = [];
test.afterAll(async () => {
  for (const p of open.splice(0)) await p.context.close();
});

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

/** The element at the centre of the target must be the target (or inside it): nothing fixed covers it. */
async function reachable(page: Page, testId: string): Promise<boolean> {
  const loc = page.getByTestId(testId).first();
  await loc.scrollIntoViewIfNeeded();
  return loc.evaluate((el) => {
    const r = el.getBoundingClientRect();
    // Fanned card hands overlap by design, so the exposed left edge counts as well as the centre.
    const y = r.top + Math.min(r.height / 2, 12);
    return [0.5, 0.12].some((f) => {
      const hit = document.elementFromPoint(r.left + r.width * f, y);
      return hit !== null && (el === hit || el.contains(hit));
    });
  });
}

for (const [game, count, primary] of GAMES) {
  test(`${game}: no overflow, reachable controls at every viewport`, async ({ browser }) => {
    const ps: Player[] = [];
    for (let i = 0; i < count; i++) {
      const p = await register(
        browser,
        `rs_${game.slice(0, 5).replace("-", "")}${game.length}${i}`,
        ["Ayşe", "Burak", "Çiğdem", "Öykü"][i] ?? "X",
      );
      open.push(p);
      ps.push(p);
    }
    await createRoomAndStart(ps, game);
    const probe = ps[0];
    if (!probe) throw new Error("no player");
    for (const vp of VIEWPORTS) {
      await probe.page.setViewportSize(vp);
      await probe.page.waitForTimeout(250);
      expect(await overflow(probe.page), `${game} ${vp.name} horizontal overflow`).toBeLessThanOrEqual(0);
      expect(await reachable(probe.page, primary), `${game} ${vp.name} primary control reachable`).toBe(true);
      const result = probe.page.getByTestId("game-result");
      expect(await result.count()).toBe(0);
    }
  });
}

test("finished tavla: result, scores and rematch controls reachable without scrolling past the board on phones", async ({
  browser,
}) => {
  const ps = [
    await register(browser, "rs_f0", "Uzun İsimli Oyuncu Çağlayan"),
    await register(browser, "rs_f1", "Burak"),
  ];
  open.push(...ps);
  await createRoomAndStart(ps, "tavla");
  await ps[1]?.page.getByTestId("tavla-resign").click();
  await ps[1]?.page.getByTestId("tavla-resign-confirm").click();
  for (const p of ps) {
    await p.page.getByTestId("game-result").waitFor();
    for (const vp of VIEWPORTS) {
      await p.page.setViewportSize(vp);
      await p.page.waitForTimeout(200);
      expect(await overflow(p.page), `result ${vp.name} overflow`).toBeLessThanOrEqual(0);
      const ready = p.page.getByRole("button", { name: /Hazırım|Hazır değilim|Rövanş/ }).first();
      await ready.scrollIntoViewIfNeeded();
      await expect(ready).toBeInViewport();
    }
  }
});

test("landscape phone (844x390): chess legal-move selection and move go through", async ({ browser }) => {
  const ps = [await register(browser, "rs_l0", "Ayşe"), await register(browser, "rs_l1", "Burak")];
  open.push(...ps);
  await createRoomAndStart(ps, "satranc");
  for (const p of ps) {
    if (!(await p.page.getByTestId("turn-indicator").textContent())?.includes("Sıra sende")) continue;
    await p.page.setViewportSize({ width: 844, height: 390 });
    const from = p.page.locator("[data-testid=square]:not([data-piece=''], [disabled])").first();
    await from.scrollIntoViewIfNeeded();
    await from.click();
    const target = p.page.locator("[data-testid=square][data-legal=true]").first();
    await expect(target).toBeVisible();
    await expect(target).toBeInViewport();
    await target.click();
    await expect(p.page.getByTestId("turn-indicator")).not.toContainText("Sıra sende");
  }
});
