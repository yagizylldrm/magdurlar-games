import { expect, type Page, test } from "@playwright/test";
import { createRoomAndStart, ownGameMessages, type Player, register, trafficOf } from "./helpers.ts";

/**
 * Four browsers play the opening of an Okey game through the UI: the 15-tile player discards, the next
 * player takes that tile from the side. Every browser only ever receives its own rack, and the rack a
 * page shows matches the projection of the version it had just received.
 */

test.describe.configure({ mode: "serial" });

const players: Player[] = [];

test.afterAll(async () => {
  for (const p of players) await p.context.close();
});

type Received = Awaited<ReturnType<typeof ownGameMessages>>["messages"][number];

interface OkeyLikeView {
  turn: number | null;
  rack?: number[];
  discards: number[][];
  indicator: number;
}

function okeyView(message: Received): OkeyLikeView {
  return message.view as OkeyLikeView;
}

async function domRack(page: Page): Promise<number[]> {
  const ids = await page.getByTestId("rack-tile").evaluateAll((els) => els.map((el) => el.getAttribute("data-tile")));
  return ids.map(Number).sort((a, b) => a - b);
}

/** The rack shown right now must equal the rack of the newest projection this browser received. */
async function expectRackMatchesLatest(player: Player): Promise<number> {
  let version = -1;
  await expect
    .poll(async () => {
      const shown = await domRack(player.page);
      const { messages } = await ownGameMessages(player);
      const latest = messages.at(-1) as Received;
      version = latest.version;
      return JSON.stringify(shown) === JSON.stringify([...(okeyView(latest).rack ?? [])].sort((a, b) => a - b));
    })
    .toBe(true);
  return version;
}

async function activePlayer(): Promise<Player> {
  for (const p of players) {
    if ((await p.page.getByTestId("turn-indicator").textContent())?.includes("Sıra sende")) return p;
  }
  throw new Error("nobody is to act");
}

test("four players start Okey and play through the UI with private racks", async ({ browser }) => {
  for (const [base, name] of [
    ["okey_a", "Ayşe"],
    ["okey_b", "Burak"],
    ["okey_c", "Cem"],
    ["okey_d", "Deniz"],
  ] as const) {
    players.push(await register(browser, base, name));
  }
  await createRoomAndStart(players, "okey", {
    configure: async (page) => {
      await page.getByLabel("Başlangıç puanı").selectOption("10");
    },
  });
  for (const p of players) {
    await expect(p.page.getByTestId("okey-board")).toHaveAttribute("data-variant", "okey");
  }
  await expect
    .poll(async () => (await Promise.all(players.map(async (p) => (await domRack(p.page)).length))).sort())
    .toEqual([14, 14, 14, 15]);

  // Version-specific check at the start: each page shows exactly its own projection's rack.
  const startVersions = await Promise.all(players.map(expectRackMatchesLatest));

  // The 15-tile player discards the first tile of its rack.
  const first = await activePlayer();
  const firstSeat = (await ownGameMessages(first)).seat;
  const tile = Number(await first.page.getByTestId("rack-tile").first().getAttribute("data-tile"));
  await first.page.locator(`[data-testid="rack-tile"][data-tile="${tile}"]`).click();
  await first.page.getByTestId("discard-selected").click();
  for (const p of players) {
    await expect(
      p.page.locator(`[data-testid="discard-pile"][data-seat="${firstSeat}"] [data-tile="${tile}"]`),
    ).toBeVisible();
  }
  await expect(first.page.locator(`[data-testid="rack-tile"][data-tile="${tile}"]`)).toHaveCount(0);
  const afterDiscard = await expectRackMatchesLatest(first);
  expect(afterDiscard).toBeGreaterThan(startVersions[players.indexOf(first)] as number);

  // The next player takes the discarded tile from the side; everyone sees the pile emptied.
  const second = await activePlayer();
  expect(second).not.toBe(first);
  await second.page.getByTestId("draw-discard").click();
  await expect(second.page.locator(`[data-testid="rack-tile"][data-tile="${tile}"]`)).toHaveCount(1);
  for (const p of players) {
    await expect(
      p.page.locator(`[data-testid="discard-pile"][data-seat="${firstSeat}"] [data-tile="${tile}"]`),
    ).toHaveCount(0);
  }
  const afterTake = await expectRackMatchesLatest(second);
  expect(afterTake).toBeGreaterThan(afterDiscard);
  for (const p of players) await expectRackMatchesLatest(p);

  // Delivery: own seat and user only, increasing versions; no other seat's rack in any captured payload.
  const own = await Promise.all(players.map((p) => ownGameMessages(p)));
  expect(new Set(own.map((o) => o.seat)).size).toBe(4);
  const racksByVersion = new Map<number, Map<number, number[]>>();
  for (const { seat, messages } of own) {
    for (const m of messages) {
      const byseat = racksByVersion.get(m.version) ?? new Map<number, number[]>();
      byseat.set(seat, okeyView(m).rack ?? []);
      racksByVersion.set(m.version, byseat);
    }
  }
  for (const { seat, messages } of own) {
    for (const m of messages) {
      const v = okeyView(m);
      const visible = new Set([...(v.rack ?? []), ...v.discards.flat(), v.indicator]);
      for (const [other, rack] of racksByVersion.get(m.version) ?? []) {
        if (other === seat) continue;
        for (const t of rack)
          expect(visible.has(t), `seat ${seat} v${m.version} shows a tile of seat ${other}`).toBe(false);
      }
    }
  }
  for (const p of players) {
    for (const payload of await trafficOf(p)) {
      expect(payload).not.toContain('"racks"');
      expect(payload).not.toContain('"stock"');
    }
  }
});
