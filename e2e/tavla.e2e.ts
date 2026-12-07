import { expect, type Locator, type Page, test } from "@playwright/test";
import { AUDIO_STUB, sounds } from "./audio-stub.ts";
import { createRoomAndStart, ownGameMessages, type Player, register } from "./helpers.ts";

/**
 * Two browsers play Tavla through the UI: configure a 1-point match, run the opening roll (ties re-roll),
 * roll, move a checker by keyboard and by mouse, take moves back, refresh mid-turn and confirm, checking that
 * the other browser shows the same board at the same version and cannot act before the confirmation. Every captured projection must be addressed to its own browser, and legal-step hints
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

const status = (p: Player) => p.page.getByTestId("tavla-status");

/** Writes a screenshot for the release notes when E2E_SHOTS names a directory. */
async function shot(page: Page, name: string): Promise<void> {
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png` });
}

/** Plays the first legal step with the mouse and waits for both browsers. */
async function moveOnce(mover: Player, players: Player[]): Promise<void> {
  const before = await version(mover);
  await mover.page.locator('[data-source="true"]').first().click();
  await mover.page.locator('[data-target="true"]').first().click();
  await waitForVersionAbove(players, before);
}

async function press(p: Player, testId: string, players: Player[]): Promise<void> {
  const before = await version(p);
  await p.page.getByTestId(testId).click();
  await waitForVersionAbove(players, before);
}

/** Safari reaches buttons with Tab only when Option is held. */
const tabKey = (page: Page) => (page.context().browser()?.browserType().name() === "webkit" ? "Alt+Tab" : "Tab");

/** Presses Tab until the focused element matches `selector` (keyboard-only navigation). */
async function tabTo(page: Page, selector: string, max = 120): Promise<void> {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press(tabKey(page));
    if (await page.evaluate((s) => document.activeElement?.matches(s) ?? false, selector)) return;
  }
  throw new Error(`could not reach ${selector} with Tab`);
}

/** Tabs through the page once and returns the identities of every focused element matching `selector`. */
async function tabReachable(page: Page, selector: string, presses = 120): Promise<Set<string>> {
  const seen = new Set<string>();
  for (let i = 0; i < presses; i++) {
    await page.keyboard.press(tabKey(page));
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
    await p.page.addInitScript(AUDIO_STUB);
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

  // Both see the provisional move; only the mover has turn controls.
  await expect(status(watcher)).toHaveText("Rakip oynuyor — hamleler onaylanmadı");
  await expect(watcher.page.getByTestId("tavla-confirm")).toHaveCount(0);
  await expect(watcher.page.getByTestId("tavla-roll")).toBeDisabled();
  await expect(mover.page.getByTestId("tavla-confirm")).toBeDisabled();
  await expect(mover.page.locator('[data-testid="tavla-die"][data-used="true"]')).toHaveCount(1);
  await expect(mover.page.getByTestId("tavla-turn-moves").getByRole("listitem")).toHaveCount(1);

  // Take it back: both boards return to the start, silently.
  await watcher.page.waitForTimeout(1100);
  const quiet = await sounds(watcher.page);
  const atUndo = await version(mover);
  // By keyboard: Safari does not focus a button that is clicked with the mouse.
  await mover.page.getByTestId("tavla-undo").press("Enter");
  await waitForVersionAbove([a, b], atUndo);
  for (const p of [a, b]) expect(await renderedPoints(p.page)).toEqual(before);
  await expect(mover.page.locator('[data-testid="tavla-die"][data-used="true"]')).toHaveCount(0);
  await expect(mover.page.getByTestId("tavla-undo")).toBeDisabled();
  // Keyboard focus is not dropped when the pressed button disables itself.
  await expect(status(mover)).toBeFocused();

  // Two moves, then start the turn over.
  await moveOnce(mover, [a, b]);
  await moveOnce(mover, [a, b]);
  await watcher.page.waitForTimeout(1100);
  const beforeReset = await sounds(watcher.page);
  expect(beforeReset).toBeGreaterThanOrEqual(quiet);
  await press(mover, "tavla-reset", [a, b]);
  for (const p of [a, b]) expect(await renderedPoints(p.page)).toEqual(before);
  await watcher.page.waitForTimeout(600);
  expect(await sounds(watcher.page)).toBe(beforeReset);

  // A refresh in the middle of the turn keeps the unconfirmed move and the controls.
  await moveOnce(mover, [a, b]);
  const midTurn = await renderedPoints(mover.page);
  const midVersion = await version(mover);
  await mover.page.reload();
  await expect(board(mover)).toHaveAttribute("data-version", String(midVersion));
  expect(await renderedPoints(mover.page)).toEqual(midTurn);
  await expect(mover.page.getByTestId("tavla-undo")).toBeEnabled();
  await expect(mover.page.getByTestId("tavla-confirm")).toBeDisabled();
  await expect(status(mover)).toContainText("zar hakkın kaldı");
  await expect(mover.page.getByTestId("tavla-status")).toHaveCount(1);
  await shot(mover.page, "desktop-mid-turn");
  await shot(watcher.page, "desktop-opponent-waiting");

  // Play out the dice. The turn does not end by itself.
  while ((await mover.page.locator('[data-source="true"]').count()) > 0) await moveOnce(mover, [a, b]);
  await expect(status(mover)).toHaveText("Hamlelerin tamamlandı — Turunu bitir");
  await expect(mover.page.getByTestId("tavla-confirm")).toBeEnabled();
  await expect(watcher.page.getByTestId("tavla-roll")).toBeDisabled();

  // Phones, portrait and landscape: status and turn controls fit the first screen.
  const desktop = mover.page.viewportSize() ?? { width: 1280, height: 720 };
  for (const [name, size] of [
    ["phone-portrait", { width: 390, height: 844 }],
    ["phone-landscape", { width: 844, height: 390 }],
    ["phone-narrow", { width: 360, height: 740 }],
    ["desktop-controls", { width: 1280, height: 720 }],
  ] as const) {
    await mover.page.setViewportSize(size);
    await mover.page.evaluate(() => window.scrollTo(0, 0));
    await shot(mover.page, name);
    for (const id of ["tavla-status", "tavla-undo", "tavla-reset", "tavla-confirm"]) {
      await expect(mover.page.getByTestId(id), `${name} ${id}`).toBeInViewport({ ratio: 1 });
    }
  }
  await mover.page.setViewportSize(desktop);

  // Confirm: the opponent is told once, and both boards agree.
  await watcher.page.evaluate(() => {
    const w = window as unknown as { __turns: number };
    w.__turns = 0;
    const region = document.querySelector('[data-testid="tavla-status"]');
    if (!region) return;
    new MutationObserver(() => {
      if (region.textContent === "Sıra sende — Zar at") w.__turns++;
    }).observe(region, { subtree: true, childList: true, characterData: true });
  });
  await watcher.page.waitForTimeout(1100);
  const beforeConfirm = await sounds(watcher.page);
  await press(mover, "tavla-confirm", [a, b]);
  await expect(status(mover)).toHaveText("Tur tamamlandı — Rakibin sırası");
  await expect(status(watcher)).toHaveText("Sıra sende — Zar at");
  await expect(watcher.page.getByTestId("tavla-roll")).toBeEnabled();
  await expect.poll(() => sounds(watcher.page)).toBeGreaterThan(beforeConfirm);
  await watcher.page.waitForTimeout(600);
  const chimed = await sounds(watcher.page);
  await watcher.page.waitForTimeout(900);
  expect(await sounds(watcher.page)).toBe(chimed);
  expect(await watcher.page.evaluate(() => (window as unknown as { __turns: number }).__turns)).toBe(1);
  expect(await renderedPoints(mover.page)).toEqual(await renderedPoints(watcher.page));
  await shot(mover.page, "desktop-turn-confirmed");

  // The opponent can now roll and gets turn controls of their own.
  expect(await rollOnce([a, b])).toBe(true);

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
