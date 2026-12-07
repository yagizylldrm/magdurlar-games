import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";
import { createRoomAndStart, type Player, register } from "./helpers.ts";
import { type Wire, wire } from "./wire.ts";

/**
 * Release checks: what a browser may still do around a slow broadcast, a lost connection and a closed table,
 * plus the turn messages that only had unit coverage.
 */
const PHONE = { width: 390, height: 844 };
const open: Player[] = [];
test.afterEach(async () => {
  for (const p of open.splice(0)) await p.context.close();
});

type Wired = Player & { wire: Wire };

async function seated(browser: Browser, base: string, names: string[], gameId: string): Promise<Wired[]> {
  const players: Wired[] = [];
  for (const [i, name] of names.entries()) {
    const player = await register(browser, `${base}${i}`, name);
    open.push(player);
    players.push({ ...player, wire: await wire(player.page) });
  }
  await createRoomAndStart(players, gameId);
  return players;
}

async function mover(players: Wired[]): Promise<Wired> {
  let found: Wired | undefined;
  await expect
    .poll(async () => {
      found = undefined;
      for (const p of players) {
        const turn = (await p.page.getByTestId("turn-indicator").textContent())?.trim();
        if (turn === "Sıra sende") found = p;
      }
      return found !== undefined;
    })
    .toBe(true);
  return found as Wired;
}

const status = (p: Player) => p.page.getByTestId("game-status");
const detail = (p: Player) => p.page.getByTestId("game-status-detail");
const handCards = (p: Player) => p.page.getByTestId("hand-card");

async function touchable(control: Locator): Promise<void> {
  await control.scrollIntoViewIfNeeded();
  await expect(control).toBeInViewport({ ratio: 1 });
  expect((await control.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(40);
}

async function noSidewaysScroll(page: Page): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

/** Cuts this player's connection, lets `meanwhile` happen, then waits until the board is usable again. */
async function dropAndReturn(p: Wired, meanwhile: () => Promise<void> = async () => {}): Promise<void> {
  await p.wire.cut();
  await expect(status(p)).toHaveAttribute("data-kind", "offline");
  await meanwhile();
  p.wire.restore();
  await expect(status(p)).not.toHaveAttribute("data-kind", "offline");
}

test("pişti: controls stay locked until the acknowledged move is on the board, and send it once", async ({
  browser,
}) => {
  const players = await seated(browser, "lk", ["Ayşe", "Burak"], "pisti");
  const actor = await mover(players);
  await expect.poll(() => actor.wire.upgraded()).toBe(true);
  const actions = () => actor.wire.sent.filter((f) => f.includes('"game:action"')).length;

  // The acknowledgement arrives, but every projection (push or re-read) is delayed.
  actor.wire.hold((frame) => frame.includes('"gameSessionId"') && frame.includes('"view"'));
  await handCards(actor).first().dblclick();
  await expect
    .poll(() => actor.wire.received.some((f) => /^43\d+\[\{"ok":true,"data":\{"version":/.test(f)))
    .toBe(true);
  await expect(status(actor)).toHaveAttribute("data-kind", "sending");
  await expect(handCards(actor).first()).toBeDisabled();
  expect(actions()).toBe(1);

  actor.wire.release();
  await expect(status(actor)).not.toHaveAttribute("data-kind", "sending");
  await expect(handCards(actor)).toHaveCount(3);
  expect(actions()).toBe(1);
});

test("pişti: an absent player is named with a countdown; a capture is reported once", async ({ browser }) => {
  test.setTimeout(150_000);
  const players = await seated(browser, "ab", ["Ayşe", "Burak"], "pisti");
  const first = await mover(players);
  const other = players.find((p) => p !== first) as Wired;

  await dropAndReturn(first, async () => {
    await expect(status(other)).toHaveAttribute("data-kind", "peerOffline");
    await expect(status(other)).toContainText(`${first.displayName} bağlantısı koptu — dönmesi bekleniyor`);
    await expect(other.page.getByTestId("reconnect-countdown")).toHaveText(/^0:(1\d|20)$/);
  });
  await expect(status(other)).toHaveAttribute("data-kind", "opponent");
  await expect(other.page.getByTestId("reconnect-countdown")).toHaveCount(0);

  // Take the pile whenever a card allows it (same rank, or a Vale); every deal has Vales, so this ends quickly.
  const rankOf = (card: string | null) => card?.slice(1) ?? "";
  let captor: Wired | undefined;
  for (let turn = 0; turn < 40 && !captor; turn++) {
    const actor = await mover(players);
    const top = actor.page.getByTestId("table-top");
    const rank = (await top.count()) > 0 ? rankOf(await top.getAttribute("data-card")) : null;
    const cards = await handCards(actor).evaluateAll((els) => els.map((e) => e.getAttribute("data-card") ?? ""));
    const taking = rank ? cards.find((c) => rankOf(c) === rank || rankOf(c) === "11") : undefined;
    const card = taking ?? (cards.find((c) => rankOf(c) !== "11") as string | undefined) ?? (cards[0] as string);
    await actor.page.locator(`[data-testid="hand-card"][data-card="${card}"]`).click();
    await expect(actor.page.getByTestId("turn-indicator")).not.toHaveText("Sıra sende");
    if (taking) captor = actor;
  }
  expect(captor, "no capture happened").toBeDefined();
  const taken = new RegExp(`${captor?.displayName} yerdeki kartları aldı\\.|Pişti! |Vale piştisi! `);
  for (const p of players) await expect(detail(p)).toHaveText(taken);
  const watcher = players.find((p) => p !== captor) as Wired;
  await watcher.page.reload();
  await expect(status(watcher)).toBeVisible();
  await expect(status(watcher)).not.toContainText(taken);
});

test("batak on a phone: after three passes the last player is told why they cannot pass", async ({ browser }) => {
  const players = await seated(browser, "fb", ["Ayşe", "Burak", "Cem", "Deniz"], "ihaleli-batak");
  for (const p of players) await p.page.setViewportSize(PHONE);
  for (let i = 0; i < 3; i++) {
    const actor = await mover(players);
    await actor.page.getByTestId("bid-pass").click();
    await touchable(actor.page.getByTestId("batak-confirm"));
    await touchable(actor.page.getByTestId("batak-cancel"));
    await actor.page.getByTestId("batak-confirm").click();
    await expect(actor.page.getByTestId("turn-indicator")).not.toHaveText("Sıra sende");
  }
  const last = await mover(players);
  await expect(status(last)).toContainText("Sıra sende — İhale vermek zorunlu");
  await expect(detail(last)).toHaveText("Herkes pas geçti.");
  await expect(last.page.getByTestId("bid-pass")).toBeDisabled();
  await expect(last.page.getByTestId("bid-pass")).toHaveAccessibleDescription(
    "Herkes pas geçti; ihale vermek zorunlu.",
  );
  await noSidewaysScroll(last.page);
});

test("tavla on a phone: turn controls are reachable and a selection does not survive a reconnect", async ({
  browser,
}) => {
  const players = await seated(browser, "tv", ["Ayşe", "Burak"], "tavla");
  for (const p of players) await p.page.setViewportSize(PHONE);
  const board = (players[0] as Wired).page.getByTestId("tavla-board");
  for (let i = 0; i < 20 && (await board.getAttribute("data-phase")) !== "move"; i++) {
    for (const p of players) {
      const roll = p.page.getByTestId("tavla-roll");
      if (await roll.isEnabled()) {
        const before = await board.getAttribute("data-version");
        await roll.click();
        await expect(board).not.toHaveAttribute("data-version", before ?? "");
        break;
      }
    }
  }
  const actor = await mover(players);
  const targets = actor.page.locator('[data-target="true"]');
  await actor.page.locator('[data-source="true"]').first().click();
  await expect(targets.first()).toBeVisible();
  await dropAndReturn(actor);
  await expect(actor.page.locator('[data-source="true"]').first()).toBeVisible();
  await expect(targets).toHaveCount(0);

  await actor.page.locator('[data-source="true"]').first().click();
  await targets.first().click();
  for (const id of ["tavla-undo", "tavla-reset", "tavla-confirm"]) await touchable(actor.page.getByTestId(id));
  await expect(actor.page.getByTestId("tavla-undo")).toBeEnabled();
  await noSidewaysScroll(actor.page);
});

test("101 okey on a phone: groups and undo are dropped when moves were missed; the order stays", async ({
  browser,
}) => {
  const players = await seated(browser, "gp", ["Ayşe", "Burak", "Cem", "Deniz"], "okey-101");
  const actor = await mover(players);
  const { page } = actor;
  await page.setViewportSize(PHONE);
  const rack = page.getByTestId("rack-tile");
  const shown = () => rack.evaluateAll((els) => els.map((e) => e.getAttribute("data-tile")));
  await rack.first().click();
  await page.getByTestId("discard-selected").click();
  await expect(rack).toHaveCount(21);

  await page.getByTestId("sort-pairs").click();
  const sorted = await shown();
  await rack.nth(0).click();
  await rack.nth(1).click();
  await page.getByTestId("make-group").click();
  await expect(page.getByTestId("pending-group")).toHaveCount(1);
  await touchable(page.getByTestId("rack-undo"));
  await noSidewaysScroll(page);

  // Nothing was missed: the arrangement is kept.
  await dropAndReturn(actor);
  await expect(page.getByTestId("pending-group")).toHaveCount(1);

  const next = await mover(players);
  await dropAndReturn(actor, async () => {
    await next.page.getByTestId("draw-stock").click();
    await expect(next.page.getByTestId("rack-tile")).toHaveCount(22);
  });
  await expect(page.getByTestId("pending-group")).toHaveCount(0);
  await expect(page.getByTestId("rack-undo")).toBeDisabled();
  expect(await shown()).toEqual(sorted);
});

test("a table closed while away stays closed when its notice beats the reconnect answer", async ({ browser }) => {
  const players = await seated(browser, "cr", ["Ayşe", "Burak"], "tavla");
  const [stayer, leaver] = players as [Wired, Wired];
  const code = leaver.page.url().split("/").at(-1) as string;
  const roomId = leaver.wire.received
    .map((f) => new RegExp(`"id":"([0-9a-f-]{36})","code":"${code}"`).exec(f)?.[1])
    .find(Boolean);
  expect(roomId, "room id not seen on the wire").toBeDefined();
  const CLOSED = "Bağlantı süresi dolduğu için masa kapatıldı.";

  await leaver.wire.cut();
  await expect(stayer.page.getByText(CLOSED)).toBeVisible({ timeout: 40_000 });
  leaver.wire.injectBefore(
    // The reconnect's room:sync answer: this player no longer has a room.
    (packet) => /^43\d*\[\{"ok":true,"data":null\}\]$/.test(packet),
    `42${JSON.stringify(["room:closed", { roomId, reason: "timeout" }])}`,
  );
  leaver.wire.restore();
  await expect.poll(() => leaver.wire.injected(), { timeout: 20_000 }).toBe(true);
  // The reconnect answer lands after the notice and must not replace it with an offer to sit down again.
  await leaver.page.waitForTimeout(2_000);
  await expect(leaver.page.getByText(CLOSED)).toBeVisible();
  await expect(leaver.page.getByRole("button", { name: "Tekrar otur" })).toHaveCount(0);
});
