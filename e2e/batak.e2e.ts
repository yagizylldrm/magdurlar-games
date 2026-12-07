import { expect, type Page, test } from "@playwright/test";
import { createRoomAndStart, ownGameMessages, type Player, register, trafficOf } from "./helpers.ts";

/**
 * İhaleli and Eşli Batak with four browsers: auction, trump selection and a full first trick through the
 * UI. Every browser may only ever receive its own hand; the private cards of each captured version are
 * compared with what the page showed at that version, and nothing of other seats leaks into the traffic.
 */

interface BatakMessageView {
  seat: number;
  phase: string;
  turn: number | null;
  hand: string[];
  legalCards: string[];
  trick: { seat: number; card: string }[];
  lastTrick: { cards: { seat: number; card: string }[] } | null;
}

const NAMES = ["Ali", "Burcu", "Cem", "Derya"];

async function registerFour(browser: Parameters<typeof register>[0], tag: string): Promise<Player[]> {
  const players: Player[] = [];
  for (const [i, name] of NAMES.entries()) players.push(await register(browser, `${tag}${i}`, name));
  return players;
}

async function turnText(page: Page): Promise<string> {
  return ((await page.getByTestId("turn-indicator").textContent()) ?? "").trim();
}

/** The one player whose indicator says it is their turn. */
async function activePlayer(players: Player[]): Promise<Player> {
  let found: Player | undefined;
  await expect
    .poll(async () => {
      const mine: Player[] = [];
      for (const p of players) if ((await turnText(p.page)) === "Sıra sende") mine.push(p);
      found = mine.length === 1 ? mine[0] : undefined;
      return found !== undefined;
    })
    .toBe(true);
  return found as Player;
}

/** Clicks as `actor` and waits until the actor's own page has moved on (no stale "Sıra sende"). */
async function actAndSettle(actor: Player, click: () => Promise<void>, continues = false): Promise<void> {
  await click();
  if (!continues) await expect(actor.page.getByTestId("turn-indicator")).not.toHaveText("Sıra sende");
}

async function handCards(page: Page): Promise<string[]> {
  return page.getByTestId("hand-card").evaluateAll((els) => els.map((e) => e.getAttribute("data-card") ?? ""));
}

async function enabledCards(page: Page): Promise<string[]> {
  return page
    .locator('[data-testid="hand-card"]:enabled')
    .evaluateAll((els) => els.map((e) => e.getAttribute("data-card") ?? ""));
}

async function lastView(player: Player): Promise<{ version: number; view: BatakMessageView }> {
  const { messages } = await ownGameMessages(player);
  const last = messages.at(-1);
  if (!last) throw new Error("no messages");
  return { version: last.version, view: last.view as BatakMessageView };
}

/** Waits until the player's latest received projection satisfies the predicate, then returns it. */
async function latestWhere(player: Player, predicate: (view: BatakMessageView) => boolean) {
  let result = await lastView(player);
  await expect
    .poll(async () => {
      result = await lastView(player);
      return predicate(result.view);
    })
    .toBe(true);
  return result;
}

test.describe.configure({ mode: "serial" });

let players: Player[] = [];
test.afterEach(async () => {
  for (const p of players) await p.context.close();
  players = [];
});

test("İhaleli Batak: auction, trump and a first trick; each browser sees only its own hand", async ({ browser }) => {
  players = await registerFour(browser, "batak");
  await createRoomAndStart(players, "ihaleli-batak", {
    configure: async (page) => {
      await page.getByLabel("El sayısı").selectOption("4");
    },
  });
  for (const p of players) {
    await expect(p.page.getByTestId("batak-table")).toHaveAttribute("data-phase", "bidding");
    await expect(p.page.getByTestId("hand-card")).toHaveCount(13);
  }

  // Version-by-version check of the initial deal: the DOM hand is exactly the hand of the latest projection.
  const dealt = new Set<string>();
  for (const p of players) {
    const { view } = await latestWhere(p, (v) => v.phase === "bidding");
    expect([...(await handCards(p.page))].sort()).toEqual([...view.hand].sort());
    for (const card of view.hand) {
      expect(dealt.has(card), `card ${card} dealt twice`).toBe(false);
      dealt.add(card);
    }
  }
  expect(dealt.size).toBe(52);

  // Auction: the first bidder opens at 5, the others pass, only the bidder names trumps.
  const bidder = await activePlayer(players);
  await expect(bidder.page.getByTestId("bid-4")).toHaveCount(0);
  await actAndSettle(bidder, () =>
    bidder.page
      .getByRole("button", { name: "5 ihale seç" })
      .click()
      .then(() => bidder.page.getByTestId("batak-confirm").click()),
  );
  for (const p of players) await expect(p.page.getByTestId("auction-bar")).toContainText("En yüksek ihale: 5");
  for (let i = 0; i < 3; i++) {
    const next = await activePlayer(players);
    expect(next).not.toBe(bidder);
    await actAndSettle(next, () =>
      next.page
        .getByRole("button", { name: "Pas seç" })
        .click()
        .then(() => next.page.getByTestId("batak-confirm").click()),
    );
  }
  for (const p of players) await expect(p.page.getByTestId("batak-table")).toHaveAttribute("data-phase", "trump");
  expect(await activePlayer(players)).toBe(bidder);
  for (const p of players.filter((x) => x !== bidder)) await expect(p.page.getByTestId("trump-picker")).toHaveCount(0);
  await actAndSettle(
    bidder,
    () =>
      bidder.page
        .getByRole("button", { name: "Koz: Maça" })
        .click()
        .then(() => bidder.page.getByTestId("batak-confirm").click()),
    true,
  );
  for (const p of players) {
    await expect(p.page.getByTestId("batak-table")).toHaveAttribute("data-phase", "playing");
    await expect(p.page.getByTestId("batak-status")).toContainText("Koz: ♠ Maça");
  }

  // Play the first trick through the UI. At each step the DOM must match the latest projection exactly:
  // hand, and which cards are enabled (the server's legal cards).
  const played: string[] = [];
  for (let i = 0; i < 4; i++) {
    const actor = await activePlayer(players);
    const { view } = await latestWhere(actor, (v) => v.phase === "playing" && v.trick.length === i);
    expect([...(await handCards(actor.page))].sort()).toEqual([...view.hand].sort());
    await expect.poll(async () => [...(await enabledCards(actor.page))].sort()).toEqual([...view.legalCards].sort());
    expect(view.legalCards.length).toBeGreaterThan(0);
    for (const other of players.filter((x) => x !== actor)) {
      expect(await enabledCards(other.page)).toEqual([]);
    }
    const card = view.legalCards[0] as string;
    await actAndSettle(
      actor,
      () => actor.page.locator(`[data-testid="hand-card"][data-card="${card}"]`).click(),
      i === 3,
    );
    played.push(card);
    for (const p of players) await expect(p.page.getByTestId("trick-card")).toHaveCount(i < 3 ? i + 1 : 0);
  }
  for (const p of players) {
    await expect(p.page.getByTestId("last-trick-card")).toHaveCount(4);
    await expect(p.page.getByTestId("seat-panel")).toHaveCount(4);
    await expect(p.page.getByTestId("hand-card")).toHaveCount(12);
  }
  // The winner of the trick leads the next one.
  const nextLeader = await activePlayer(players);
  const afterTrick = await latestWhere(
    nextLeader,
    (v) => v.phase === "playing" && v.trick.length === 0 && v.lastTrick !== null,
  );
  expect(afterTrick.view.lastTrick?.cards.map((t) => t.card)).toEqual(played);

  // Delivery: every captured projection was addressed to its browser (ownGameMessages asserts seat, user and
  // version order), and at each version no seat's hand shows up in another seat's payload.
  const perPlayer = new Map<number, Map<number, BatakMessageView>>();
  for (const p of players) {
    const { seat, messages } = await ownGameMessages(p);
    perPlayer.set(seat, new Map(messages.map((m) => [m.version, m.view as BatakMessageView])));
    const traffic = (await trafficOf(p)).join("");
    for (const forbidden of ['"hands":[[', '"deck"', '"played"', "card_played", "trick_won", '"order"']) {
      expect(traffic.includes(forbidden), `${p.displayName} traffic contains ${forbidden}`).toBe(false);
    }
  }
  expect(perPlayer.size).toBe(4);
  let compared = 0;
  for (const [seat, views] of perPlayer) {
    for (const [version, view] of views) {
      expect(view.seat).toBe(seat);
      for (const [otherSeat, otherViews] of perPlayer) {
        const other = otherViews.get(version);
        if (otherSeat === seat || !other) continue;
        const raw = JSON.stringify({ ...other, lastTrick: null });
        for (const card of view.hand)
          expect(raw.includes(`"${card}"`), `v${version}: ${card} leaked to seat ${otherSeat}`).toBe(false);
        compared++;
      }
    }
  }
  expect(compared).toBeGreaterThan(20);
});

test("Eşli Batak: minimum bid 7 and team labels", async ({ browser }) => {
  players = await registerFour(browser, "esli");
  await createRoomAndStart(players, "esli-batak", {
    configure: async (page) => {
      await page.getByLabel("El sayısı").selectOption("4");
    },
  });
  for (const p of players) await expect(p.page.getByTestId("batak-table")).toHaveAttribute("data-phase", "bidding");
  const bidder = await activePlayer(players);
  await expect(bidder.page.getByTestId("bid-6")).toHaveCount(0);
  await expect(bidder.page.getByTestId("bid-7")).toBeVisible();
  await expect(bidder.page.getByTestId("bid-13")).toBeVisible();
  await actAndSettle(bidder, () =>
    bidder.page
      .getByRole("button", { name: "7 ihale seç" })
      .click()
      .then(() => bidder.page.getByTestId("batak-confirm").click()),
  );
  for (const p of players) {
    await expect(p.page.getByTestId("auction-bar")).toContainText("En yüksek ihale: 7");
    await expect(p.page.getByTestId("seat-panel").first()).toContainText("Takım");
    await expect(p.page.getByTestId("team-scores")).toBeVisible();
  }
  const next = await activePlayer(players);
  // The next bidder must go above 7.
  await expect(next.page.getByTestId("bid-7")).toHaveCount(0);
  await expect(next.page.getByTestId("bid-8")).toBeVisible();
  for (const p of players) await ownGameMessages(p);
});
