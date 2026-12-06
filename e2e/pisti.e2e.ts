import { expect, type Page, test } from "@playwright/test";
import { createRoomAndStart, gameMessages, ownGameMessages, type Player, register } from "./helpers.ts";

/**
 * Two browsers play Pişti through the UI. Every projection each browser received is addressed to its own
 * seat; at specific versions the hand a page showed equals that version's private hand, and no payload
 * ever carries the other seat's cards or a hidden field.
 */

interface PistiViewLike {
  turn: number | null;
  hand: string[];
  tableTop: string | null;
  tableCount: number;
}

const HIDDEN_KEYS = ['"hands"', '"stock"', '"captured"', '"pile"', '"faceDown"', '"lastCapturer"'];

test.describe.configure({ mode: "serial" });

let players: Player[] = [];

test.afterAll(async () => {
  for (const p of players) await p.context.close();
});

async function shownHand(page: Page): Promise<string[]> {
  const cards = page.getByTestId("my-hand").locator("[data-card]");
  return (await cards.evaluateAll((els) => els.map((e) => e.getAttribute("data-card") ?? ""))).sort();
}

async function shownVersion(page: Page): Promise<number> {
  return Number(await page.getByTestId("pisti-board").getAttribute("data-version"));
}

async function waitForVersion(page: Page, version: number): Promise<void> {
  await expect.poll(() => shownVersion(page)).toBeGreaterThanOrEqual(version);
}

test("two players play Pişti with private hands", async ({ browser }) => {
  const a = await register(browser, "pisti_a", "Pişti Ayşe");
  const b = await register(browser, "pisti_b", "Pişti Burak");
  players = [a, b];
  await createRoomAndStart(players, "pisti", {
    configure: async (page) => {
      await page.getByLabel("Bitiş puanı").selectOption("51");
    },
  });
  for (const p of players) {
    await expect(p.page.getByTestId("pisti-board")).toBeVisible();
    await expect(p.page.getByTestId("my-hand").locator("[data-card]")).toHaveCount(4);
    await expect(p.page.getByTestId("table-count")).toHaveText("4");
  }

  // Snapshots of (version, DOM hand) taken right after each page settled on a version.
  const snapshots: { player: Player; version: number; hand: string[] }[] = [];
  const snapshot = async () => {
    for (const p of players)
      snapshots.push({ player: p, version: await shownVersion(p.page), hand: await shownHand(p.page) });
  };
  await snapshot();

  for (let move = 0; move < 6; move++) {
    const actor = (await a.page.getByTestId("turn-indicator").textContent())?.includes("Sıra sende") ? a : b;
    const watcher = actor === a ? b : a;
    const version = await shownVersion(actor.page);
    const topEl = actor.page.getByTestId("table-top");
    const top = (await topEl.count()) > 0 ? await topEl.getAttribute("data-card") : null;
    const hand = await shownHand(actor.page);
    // Prefer a card that neither matches the top nor is a Vale, so it visibly lands on the pile.
    const rankOf = (c: string | null) => c?.slice(1) ?? "";
    const card = hand.find((c) => rankOf(c) !== rankOf(top) && rankOf(c) !== "11") ?? (hand[0] as string);
    const lands = rankOf(card) !== rankOf(top) && rankOf(card) !== "11";
    await actor.page.getByTestId("my-hand").locator(`[data-card="${card}"]`).click();
    await waitForVersion(actor.page, version + 1);
    await waitForVersion(watcher.page, version + 1);
    if (lands) await expect(watcher.page.getByTestId("table-top")).toHaveAttribute("data-card", card);
    await expect(actor.page.getByTestId("my-hand").locator(`[data-card="${card}"]`)).toHaveCount(0);
    await snapshot();
  }

  // Every projection was addressed to the browser's own seat and user, with increasing versions.
  const own = new Map<Player, Awaited<ReturnType<typeof ownGameMessages>>>();
  for (const p of players) own.set(p, await ownGameMessages(p));
  expect(own.get(a)?.seat).not.toBe(own.get(b)?.seat);

  // At each recorded version the page showed exactly that version's private hand.
  let checked = 0;
  for (const s of snapshots) {
    const message = own.get(s.player)?.messages.find((m) => m.version === s.version);
    expect(message, `${s.player.username} has no message for v${s.version}`).toBeDefined();
    if (!message) throw new Error("missing message");
    expect([...(message.view as PistiViewLike).hand].sort()).toEqual(s.hand);
    checked++;
  }
  expect(checked).toBeGreaterThanOrEqual(14);

  // No payload a browser received carries the other seat's cards of the same version, or hidden fields.
  for (const p of players) {
    const other = p === a ? b : a;
    const otherHands = new Map(
      (own.get(other)?.messages ?? []).map((m) => [m.version, (m.view as PistiViewLike).hand]),
    );
    // Every captured push and sync reply (not the per-version deduplicated list), so none is skipped.
    for (const r of await gameMessages(p)) {
      const json = JSON.stringify(r.message);
      for (const key of HIDDEN_KEYS) expect(json).not.toContain(key);
      for (const card of otherHands.get(r.message.version) ?? [])
        expect(json, `v${r.message.version} (${r.source}) leaks ${card}`).not.toContain(`"${card}"`);
    }
  }
});
