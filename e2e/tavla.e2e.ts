import { expect, type Locator, type Page, test } from "@playwright/test";
import { createRoomAndStart, ownGameMessages, type Player, register } from "./helpers.ts";

/**
 * Two browsers play Tavla through the UI: configure a 1-point match, run the opening roll (ties re-roll),
 * roll, move a checker by keyboard and by mouse, and check that the other browser shows the same board at
 * the same version. Every captured projection must be addressed to its own browser, and legal-step hints
 * only ever reach the seat that is moving. Finally a resignation ends the match.
 */

test.describe.configure({ mode: "serial" });

let a: Player;
let b: Player;
const cspErrors: string[] = [];

test.afterAll(async () => {
  await a?.context.close();
  await b?.context.close();
});

const board = (p: Player): Locator => p.page.getByTestId("tavla-board");

async function version(p: Player): Promise<number> {
  return Number(await board(p).getAttribute("data-version"));
}

async function phase(p: Player): Promise<string> {
  return (await board(p).getAttribute("data-phase")) ?? "";
}

/** Points as rendered: point → "owner:count". */
async function renderedPoints(page: Page): Promise<string[]> {
  return page.getByTestId("tavla-point").evaluateAll((els) =>
    els
      .map(
        (el) =>
          [
            Number(el.getAttribute("data-point")),
            `${el.getAttribute("data-owner")}:${el.getAttribute("data-count")}`,
          ] as const,
      )
      .sort((x, y) => x[0] - y[0])
      .map(([, v]) => v),
  );
}

async function waitForVersionAbove(players: Player[], v: number): Promise<number> {
  for (const p of players) await expect.poll(() => version(p)).toBeGreaterThan(v);
  const versions = await Promise.all(players.map(version));
  const top = Math.max(...versions);
  for (const p of players) await expect.poll(() => version(p)).toBe(top);
  return top;
}

/** Clicks the roll button of whichever player may roll; returns false when nobody can. */
async function rollOnce(players: Player[]): Promise<boolean> {
  for (const p of players) {
    const roll = p.page.getByTestId("tavla-roll");
    if (await roll.isEnabled()) {
      const before = await version(p);
      await roll.click();
      await waitForVersionAbove(players, before);
      return true;
    }
  }
  return false;
}

/** Presses Tab until the focused element matches `selector` (keyboard-only navigation). */
async function tabTo(page: Page, selector: string, max = 120): Promise<void> {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press("Tab");
    if (await page.evaluate((s) => document.activeElement?.matches(s) ?? false, selector)) return;
  }
  throw new Error(`could not reach ${selector} with Tab`);
}

/** Tabs through the page once and returns the identities of every focused element matching `selector`. */
async function tabReachable(page: Page, selector: string, presses = 120): Promise<Set<string>> {
  const seen = new Set<string>();
  for (let i = 0; i < presses; i++) {
    await page.keyboard.press("Tab");
    const id = await page.evaluate(
      (s) =>
        document.activeElement?.matches(s)
          ? (document.activeElement.getAttribute("data-point") ?? document.activeElement.getAttribute("data-testid"))
          : null,
      selector,
    );
    if (id) seen.add(id);
  }
  return seen;
}

function viewPoints(view: unknown): string[] {
  const points = (view as { points: { owner: number | null; count: number }[] }).points;
  return points.map((pt) => `${pt.owner ?? ""}:${pt.count}`);
}

test("two players start Tavla and see each other's moves", async ({ browser }) => {
  a = await register(browser, "tavla_a", "Ayşe");
  b = await register(browser, "tavla_b", "Berk");
  for (const p of [a, b]) {
    p.page.on("console", (msg) => {
      if (/Content Security Policy/i.test(msg.text())) cspErrors.push(msg.text());
    });
  }
  await createRoomAndStart([a, b], "tavla", {
    configure: async (page) => {
      await page.getByLabel("Maç kaç puan?").selectOption("1");
    },
  });
  for (const p of [a, b]) {
    await expect(board(p)).toBeVisible();
    await expect(board(p)).toHaveAttribute("data-phase", "opening");
    await expect(p.page.getByTestId("tavla-score")).toContainText("1 puanlık maç");
    await expect(p.page.getByTestId("tavla-point")).toHaveCount(24);
  }

  // Opening roll: each player rolls one die; ties re-roll until a starter is decided.
  for (let i = 0; i < 20 && (await phase(a)) === "opening"; i++) expect(await rollOnce([a, b])).toBe(true);
  expect(await phase(a)).toBe("roll");
  for (const p of [a, b]) await expect(p.page.getByTestId("tavla-opening")).toContainText("başlıyor");

  // The starter rolls both dice. From the starting position every roll has a legal move.
  expect(await rollOnce([a, b])).toBe(true);
  expect(await phase(a)).toBe("move");
  const mover = (await a.page.locator('[data-source="true"]').count()) > 0 ? a : b;
  const watcher = mover === a ? b : a;
  expect(await watcher.page.locator('[data-source="true"]').count()).toBe(0);
  await expect(mover.page.getByTestId("turn-indicator")).toHaveText("Sıra sende");
  await expect(watcher.page.getByTestId("turn-indicator")).toContainText("Sıra:");
  await expect(mover.page.getByTestId("tavla-die")).not.toHaveCount(0);

  // First step by keyboard only: Tab to a movable checker, Enter, Tab to a highlighted destination, Enter.
  const before = await renderedPoints(watcher.page);
  let v = await version(mover);
  await tabTo(mover.page, '[data-testid="tavla-point"][data-source="true"]');
  await mover.page.keyboard.press("Enter");
  await expect(mover.page.locator('[data-target="true"]').first()).toBeVisible();
  // Every highlighted destination must be reachable with Tab, not just one of them.
  const targetIds = await mover.page
    .locator('[data-target="true"]')
    .evaluateAll((els) => els.map((el) => el.getAttribute("data-point") ?? el.getAttribute("data-testid")));
  expect([...(await tabReachable(mover.page, '[data-target="true"]'))].sort()).toEqual([...targetIds].sort());
  await tabTo(mover.page, '[data-target="true"]');
  await mover.page.keyboard.press("Enter");
  v = await waitForVersionAbove([a, b], v);
  const afterFirst = await renderedPoints(watcher.page);
  expect(afterFirst).not.toEqual(before);
  expect(await renderedPoints(mover.page)).toEqual(afterFirst);
  const checkedVersion = v;

  // Second step (if the turn continues) by mouse.
  if (
    (await phase(mover)) === "move" &&
    Number(await board(mover).getAttribute("data-turn")) === (mover === a ? 0 : 1)
  ) {
    const source = mover.page.locator('[data-testid="tavla-point"][data-source="true"]').first();
    if ((await source.count()) > 0) {
      await source.click();
      await mover.page.locator('[data-target="true"]').first().click();
      v = await waitForVersionAbove([a, b], v);
      expect(await renderedPoints(mover.page)).toEqual(await renderedPoints(watcher.page));
    }
  }

  // Every projection was addressed to its own browser; at the checked version the DOM matched the payload.
  for (const p of [a, b]) {
    const { seat, messages } = await ownGameMessages(p);
    const atVersion = messages.find((m) => m.version === checkedVersion);
    expect(atVersion, `${p.username} has v${checkedVersion}`).toBeDefined();
    expect(viewPoints(atVersion?.view)).toEqual(afterFirst);
    for (const m of messages) {
      const view = m.view as { phase: string; turn: number; legalSteps: unknown[]; seat: number | null };
      expect(view.seat).toBe(seat);
      if (view.phase !== "move" || view.turn !== seat) expect(view.legalSteps).toEqual([]);
    }
  }
});

test("resigning ends the match for both players", async () => {
  await b.page.getByTestId("tavla-resign").click();
  await b.page.getByTestId("tavla-resign-confirm").click();
  // Once the session completes the room shows its result panel instead of the board.
  for (const p of [a, b]) {
    const result = p.page.getByRole("region", { name: "Oyun bitti" });
    await expect(result).toBeVisible();
    await expect(result).toContainText(`Kazanan: ${a.displayName}`);
  }
  for (const p of [a, b]) await ownGameMessages(p);
  expect(cspErrors).toEqual([]);
});
