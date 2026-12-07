import { expect, type Page, test, type WebSocketRoute } from "@playwright/test";
import { createRoomAndStart, type Player, register, seat } from "./helpers.ts";

/**
 * The disconnect grace in real browsers. The e2e stack uses a 20 s grace (infrastructure/scripts/e2e.sh); the
 * exact 300 s boundary is covered by the API's controlled-clock tests.
 */
const WAITING = "Bağlantı kesildi — yeniden bağlanması bekleniyor.";
const CLOSED = "Bağlantı süresi dolduğu için masa kapatıldı.";

const open: Player[] = [];
test.afterEach(async () => {
  for (const p of open.splice(0)) await p.context.close();
});

async function player(...args: Parameters<typeof register>): Promise<Player> {
  const p = await register(...args);
  open.push(p);
  return p;
}

async function shot(page: Page, name: string): Promise<void> {
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png` });
}

/** Lets the test cut this page's connection to the server (websocket and long-polling) without closing it. */
async function cuttable(page: Page): Promise<() => Promise<void>> {
  let cut = false;
  const live: WebSocketRoute[] = [];
  await page.routeWebSocket(/socket\.io/, (ws) => {
    if (cut) return void ws.close();
    ws.connectToServer();
    live.push(ws);
  });
  await page.route("**/socket.io/**", (route) => (cut ? route.abort() : route.continue()));
  // The returned function toggles between cut and connected.
  return async () => {
    cut = !cut;
    if (cut) for (const ws of live.splice(0)) await ws.close();
  };
}

test("waiting room: a countdown for the absent guest, gone when they return; a second tab does not count", async ({
  browser,
}) => {
  const owner = await player(browser, "dc_owner", "Ayşe");
  const guest = await player(browser, "dc_guest", "Burak");
  await owner.page.goto("/lobi");
  await owner.page.getByRole("button", { name: "Masa kur", exact: true }).click();
  await owner.page.getByLabel("Oyun").selectOption("tavla");
  await owner.page.getByLabel("Masa adı").fill("Bekleme masası");
  await owner.page.getByLabel("Özel").check();
  await owner.page.getByRole("button", { name: "Masayı kur" }).click();
  await expect(owner.page).toHaveURL(/\/oda\/[A-Z0-9]{6}$/);
  const url = owner.page.url();
  await guest.page.goto(url);
  await expect(seat(owner.page, guest.username)).toHaveAttribute("data-online", "true");

  const second = await guest.context.newPage();
  await second.goto(url);
  await expect(seat(second, guest.username)).toBeVisible();
  await second.close();
  await owner.page.waitForTimeout(1_500);
  await expect(seat(owner.page, guest.username)).toHaveAttribute("data-online", "true");
  await expect(owner.page.getByTestId("reconnect-notice")).toHaveCount(0);

  await guest.page.close();
  await expect(seat(owner.page, guest.username)).toHaveAttribute("data-online", "false");
  await expect(owner.page.getByTestId("reconnect-notice")).toContainText(WAITING);
  await expect(owner.page.getByTestId("reconnect-countdown")).toHaveText(/^0:(1\d|20)$/);
  await owner.page.setViewportSize({ width: 390, height: 844 });
  await shot(owner.page, "disconnect-waiting-phone");

  const back = await guest.context.newPage();
  await back.goto(url);
  await expect(seat(owner.page, guest.username)).toHaveAttribute("data-online", "true");
  await expect(owner.page.getByTestId("reconnect-notice")).toHaveCount(0);
  // Past the original deadline the seat is still theirs.
  await owner.page.waitForTimeout(22_000);
  await expect(seat(owner.page, guest.username)).toBeVisible();
});

test("active game: the table closes after the grace and both players can move on", async ({ browser }) => {
  const stayer = await player(browser, "dc_stay", "Ayşe");
  const leaver = await player(browser, "dc_leave", "Burak");
  const disconnect = await cuttable(leaver.page);
  await createRoomAndStart([stayer, leaver], "tavla");
  // The route only sees sockets opened after it was installed.
  await leaver.page.reload();
  await expect(leaver.page.getByTestId("tavla-board")).toBeVisible();

  // A lobby left open in another tab must free its controls when the table closes.
  const lobbyTab = await stayer.context.newPage();
  await lobbyTab.goto("/lobi");
  await expect(lobbyTab.getByRole("button", { name: "Masa kur", exact: true })).toBeDisabled();

  await disconnect();
  await expect(stayer.page.getByTestId("reconnect-notice")).toContainText(WAITING);
  await shot(stayer.page, "disconnect-in-game");
  // The cut-off player's own board says so instead of inviting a move.
  await expect(leaver.page.getByTestId("game-status")).toHaveAttribute("data-kind", "offline");
  await expect(stayer.page.getByText(CLOSED)).toBeVisible({ timeout: 40_000 });
  await shot(stayer.page, "disconnect-closed");
  await expect(lobbyTab.getByRole("button", { name: "Masa kur", exact: true })).toBeEnabled();
  await lobbyTab.close();

  // The absent player comes back with the page still open and is told why the table is gone.
  await disconnect();
  await expect(leaver.page.getByText(CLOSED)).toBeVisible({ timeout: 20_000 });

  for (const p of [stayer, leaver]) {
    await p.page.getByRole("link", { name: "Lobiye dön" }).click();
    await expect(p.page).toHaveURL(/\/lobi$/);
  }
  // No stale membership: a new table can be created straight away.
  await stayer.page.getByRole("button", { name: "Masa kur", exact: true }).click();
  await stayer.page.getByLabel("Oyun").selectOption("tavla");
  await stayer.page.getByLabel("Masa adı").fill("Yeni masa");
  await stayer.page.getByLabel("Özel").check();
  await stayer.page.getByRole("button", { name: "Masayı kur" }).click();
  await expect(stayer.page).toHaveURL(/\/oda\/[A-Z0-9]{6}$/);
});
