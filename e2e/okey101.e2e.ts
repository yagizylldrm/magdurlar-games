import { expect, type Page, test } from "@playwright/test";
import { type Okey101PlayerView, okeyFromIndicator, tileFace } from "../packages/shared/src/games/okey.ts";
import { createRoomAndStart, ownGameMessages, type Player, register, trafficOf } from "./helpers.ts";
import { type BotStep, nextStep } from "./okey101-bot.ts";

/**
 * A real 101 Okey game over the wire: four browsers, a random deal, one hand. A small rule-following bot
 * (okey101-bot.ts) decides what each player does from its own projection and every step is performed
 * through the UI: draw from the stock, build groups and open at 101, lay new melds and tiles onto the
 * table, discard, and play until the hand is settled. Deals are random, so a hand is replayed in a fresh
 * room until an opening and a lay-off onto an existing meld have both been played (about half of the hands).
 */

test.describe.configure({ mode: "serial" });
test.setTimeout(600_000);

const MAX_ATTEMPTS = 10;

interface Seen {
  draws: number;
  discards: number;
  openings: number;
  layNews: number;
  layoffs: number;
  finishes: number;
  settled: number;
}

/** The newest projection this browser received (scans the capture backwards; ownership is checked per attempt). */
async function view(player: Player): Promise<Okey101PlayerView & { version: number }> {
  const traffic = player.capture.traffic;
  let best: { version: number; view: Okey101PlayerView } | null = null;
  for (let i = traffic.length - 1; i >= 0 && best === null; i--) {
    const payload = traffic[i] ?? "";
    for (const packet of payload.split("\x1e").reverse()) {
      const match = /^4([23])\d*(\[.*\])$/s.exec(packet);
      if (!match) continue;
      try {
        const parsed: unknown = JSON.parse(match[2] ?? "");
        if (!Array.isArray(parsed)) continue;
        const data =
          match[1] === "2" && parsed[0] === "game:state"
            ? parsed[1]
            : match[1] === "3"
              ? (parsed[0] as { data?: unknown })?.data
              : null;
        const m = data as { version?: number; view?: Okey101PlayerView } | null;
        if (
          m &&
          typeof m.version === "number" &&
          m.view &&
          "rack" in m.view &&
          (best === null || m.version > best.version)
        ) {
          best = { version: m.version, view: m.view };
        }
      } catch {}
    }
  }
  if (!best) throw new Error("no projection yet");
  return { ...best.view, version: best.version };
}

async function waitForVersionAbove(player: Player, version: number): Promise<void> {
  await expect.poll(async () => (await view(player)).version, { timeout: 15_000 }).toBeGreaterThan(version);
}

async function selectTiles(page: Page, tiles: readonly number[]): Promise<void> {
  for (const tile of tiles) await page.locator(`[data-testid="rack-tile"][data-tile="${tile}"]`).click();
}

async function makeGroups(page: Page, groups: readonly number[][]): Promise<void> {
  for (const group of groups) {
    await selectTiles(page, group);
    await page.getByTestId("make-group").click();
  }
  await expect(page.getByTestId("pending-group")).toHaveCount(groups.length);
}

async function discardTile(page: Page, tile: number): Promise<void> {
  await page.locator(`[data-testid="rack-tile"][data-tile="${tile}"]`).click();
  await page.getByTestId("discard-selected").click();
}

async function tableTileCount(page: Page): Promise<number> {
  return page.locator('[data-testid="table-meld"] [data-tile]').count();
}

/** One bot decision, performed through the UI. Returns true when the player's turn is over. */
async function perform(player: Player, players: Player[], step: BotStep, seen: Seen): Promise<boolean> {
  const { page } = player;
  const before = (await view(player)).version;
  const tableBefore = await tableTileCount(page);
  switch (step.type) {
    case "open":
    case "layNew": {
      await makeGroups(page, step.melds);
      if (step.type === "open") {
        // The opening total is shown before the player commits.
        await expect(page.getByTestId("open-total")).toContainText(/Açılış toplamı: \d+ \/ 101|Çift sayısı/);
      }
      if (step.type === "open" && step.melds.every((m) => m.length > 2)) {
        // At 101 the total turns into an explicit "you can open" cue before the player commits.
        await expect(page.getByTestId("open-total")).toHaveAttribute("data-enough", "true");
      }
      await page.getByTestId(step.type === "open" ? "open" : "lay-new").click();
      await waitForVersionAbove(player, before);
      const laid = step.melds.flat().length;
      for (const p of players) await expect.poll(() => tableTileCount(p.page)).toBe(tableBefore + laid);
      for (const tile of step.melds.flat())
        await expect(page.locator(`[data-testid="rack-tile"][data-tile="${tile}"]`)).toHaveCount(0);
      await expect(page.getByTestId("pending-group")).toHaveCount(0);
      if (step.type === "open") seen.openings += 1;
      else seen.layNews += 1;
      return false;
    }
    case "layoff": {
      await page.locator(`[data-testid="rack-tile"][data-tile="${step.tile}"]`).click();
      await page.locator(`[data-testid="table-meld"][data-meld-id="${step.meldId}"] [data-testid="layoff"]`).click();
      await waitForVersionAbove(player, before);
      for (const p of players) await expect.poll(() => tableTileCount(p.page)).toBe(tableBefore + 1);
      await expect(
        page.locator(`[data-testid="table-meld"][data-meld-id="${step.meldId}"] [data-tile="${step.tile}"]`),
      ).toBeVisible();
      seen.layoffs += 1;
      return false;
    }
    case "finish": {
      await page.locator(`[data-testid="rack-tile"][data-tile="${step.discard}"]`).click();
      await page.getByTestId("finish").click();
      seen.finishes += 1;
      return true;
    }
    case "discard": {
      await discardTile(page, step.tile);
      seen.discards += 1;
      return true;
    }
  }
}

async function playHand(players: Player[], seen: Seen): Promise<void> {
  for (let turns = 0; turns < 400; turns++) {
    if ((await players[0]?.page.getByTestId("game-result").count()) === 1) break;
    let active: Player | undefined;
    for (const p of players) {
      if ((await p.page.getByTestId("turn-indicator").textContent())?.includes("Sıra sende")) active = p;
    }
    if (!active) {
      await players[0]?.page.waitForTimeout(100);
      continue;
    }
    const me = active;
    const start = await view(me);
    if (start.phase === "draw") {
      const stockBefore = start.stockCount;
      await me.page.getByTestId("draw-stock").click();
      await waitForVersionAbove(me, start.version);
      await expect(me.page.getByTestId("stock-count")).toHaveText(String(stockBefore - 1));
      seen.draws += 1;
    }
    for (let guard = 0; guard < 40; guard++) {
      const current = await view(me);
      if (current.phase !== "discard" || current.turn !== current.seat) break;
      const okey = okeyFromIndicator(tileFace(current.indicator) ?? { color: 0, n: 1 });
      const step = nextStep({
        rack: current.rack,
        okey,
        opened: current.opened[current.seat] ?? null,
        table: current.table,
      });
      const discardsBefore = current.discards[current.seat]?.length ?? 0;
      const over = await perform(me, players, step, seen);
      if (over) {
        // The discard (or the finishing discard) lands on this seat's pile for everyone, unless the hand ended.
        if (step.type === "discard") {
          for (const p of players) {
            await expect
              .poll(async () => (await view(p)).discards[current.seat]?.length ?? 0, { timeout: 15_000 })
              .toBe(discardsBefore + 1);
          }
        }
        break;
      }
    }
  }
  await expect((players[0] as Player).page.getByTestId("game-result")).toBeVisible();
  for (const p of players) {
    await expect(p.page.getByTestId("game-result")).toContainText("Oyun bitti");
    // The final board stays on screen under the result.
    await expect(p.page.getByTestId("okey-board")).toBeVisible();
    await expect(p.page.getByTestId("rack")).toBeVisible();
  }
  seen.settled += 1;
}

test("four players play a real 101 Okey hand: draw, open, lay onto melds, discard, settle", async ({ browser }) => {
  const seen: Seen = { draws: 0, discards: 0, openings: 0, layNews: 0, layoffs: 0, finishes: 0, settled: 0 };
  const all: Player[] = [];
  try {
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      const players: Player[] = [];
      for (const [tag, name] of [
        ["a", "Ayşe"],
        ["b", "Burak"],
        ["c", "Cem"],
        ["d", "Deniz"],
      ] as const) {
        players.push(await register(browser, `o101_${attempt}_${tag}`, name));
      }
      all.push(...players);
      await createRoomAndStart(players, "okey-101", {
        configure: async (page) => {
          await page.getByLabel("El sayısı").selectOption("1");
        },
      });
      for (const p of players) {
        await expect(p.page.getByTestId("okey-board")).toHaveAttribute("data-variant", "okey-101");
      }
      // The first player holds 22 tiles, the others 21.
      await expect
        .poll(async () => (await Promise.all(players.map((p) => p.page.getByTestId("rack-tile").count()))).sort())
        .toEqual([21, 21, 21, 22]);

      const t0 = Date.now();
      await playHand(players, seen);
      console.log(`attempt ${attempt}: settled in ${Math.round((Date.now() - t0) / 1000)}s`, JSON.stringify(seen));
      for (const p of players) await ownGameMessages(p);

      for (const p of players) {
        for (const payload of await trafficOf(p)) {
          expect(payload).not.toContain('"racks"');
          expect(payload).not.toContain('"stock"');
        }
      }
      if (seen.openings > 0 && seen.layoffs > 0) break;
    }
  } finally {
    for (const p of all) await p.context.close();
  }
  test.info().annotations.push({ type: "101-coverage", description: JSON.stringify(seen) });
  expect(seen.draws, "stock draws through the UI").toBeGreaterThan(0);
  expect(seen.discards, "discards through the UI").toBeGreaterThan(0);
  expect(seen.openings, "a valid opening through the UI").toBeGreaterThan(0);
  expect(seen.layoffs, "a tile played onto an existing meld through the UI").toBeGreaterThan(0);
  expect(seen.settled, "a hand settled").toBeGreaterThan(0);
});
