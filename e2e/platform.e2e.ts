import { type Browser, type BrowserContext, expect, type Page, test } from "@playwright/test";

/**
 * Two-browser walkthrough of the Phase 1 platform: registration, lobby, room presence and
 * readiness, reconnection to the same seat, owner-only controls, and a complete fixture game in
 * which each browser only ever sees its own hand.
 */

const PASSWORD = "correct-horse-battery";
const suffix = Date.now().toString(36).slice(-6);

interface Player {
  context: BrowserContext;
  page: Page;
  username: string;
  displayName: string;
  /** Every Socket.IO payload this browser received, over WebSocket frames or HTTP long-polling. */
  capture: Capture;
}

interface Capture {
  traffic: string[];
  /** Pending reads of long-polling response bodies; awaited before asserting. */
  reads: Promise<void>[];
  failures: string[];
}

/** All captured traffic, after every completed polling response has been read. */
async function trafficOf(player: Player): Promise<string[]> {
  await Promise.all(player.capture.reads);
  expect(player.capture.failures).toEqual([]);
  return player.capture.traffic;
}

/** Record all realtime traffic of a page from the start, whichever transport carries it. */
function captureRealtime(page: Page): Capture {
  const capture: Capture = { traffic: [], reads: [], failures: [] };
  page.on("websocket", (ws) => {
    ws.on("framereceived", (frame) => {
      if (typeof frame.payload === "string") capture.traffic.push(frame.payload);
    });
  });
  // Bodies are read only for requests that finished; failed or cancelled ones delivered nothing.
  page.on("requestfinished", (request) => {
    if (!request.url().includes("/socket.io/") || request.method() !== "GET") return;
    capture.reads.push(
      (async () => {
        try {
          const response = await request.response();
          if (response) capture.traffic.push(await response.text());
        } catch (error) {
          capture.failures.push(`${request.url()}: ${String(error)}`);
        }
      })(),
    );
  });
  return capture;
}

async function register(browser: Browser, base: string, displayName: string): Promise<Player> {
  const context = await browser.newContext();
  const page = await context.newPage();
  const capture = captureRealtime(page);
  const username = `${base}_${suffix}`;
  await page.goto("/kayit");
  await page.getByLabel("Kullanıcı adı").fill(username);
  await page.getByLabel("Görünen ad").fill(displayName);
  await page.getByLabel("Şifre").fill(PASSWORD);
  await page.getByRole("button", { name: "Hesap oluştur" }).click();
  await expect(page).toHaveURL(/\/lobi$/);
  return { context, page, username, displayName, capture };
}

function seat(page: Page, username: string) {
  return page.locator(`[data-testid="seat"][data-user="${username}"]`);
}

async function hand(page: Page): Promise<number[]> {
  return (await page.getByTestId("hand-card").allTextContents()).map((t) => Number(t.trim()));
}

test.describe.configure({ mode: "serial" });

let owner: Player;
let guest: Player;
let code = "";

test.afterAll(async () => {
  await owner?.context.close();
  await guest?.context.close();
});

test("public pages and client-side validation", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Masaya otur");
  // Eight production games, all accurately marked as not yet available.
  for (const id of ["okey-101", "okey", "tavla", "dama", "satranc", "ihaleli-batak", "esli-batak", "pisti"]) {
    await expect(page.getByTestId(`game-${id}`)).toContainText("Yakında");
  }
  await expect(page.getByTestId("game-fixture")).toHaveCount(0);

  await page.goto("/kayit");
  await page.getByLabel("Kullanıcı adı").fill("A!");
  await page.getByLabel("Görünen ad").fill("Deneme");
  await page.getByLabel("Şifre").fill("kisa");
  await page.getByRole("button", { name: "Hesap oluştur" }).click();
  await expect(page.getByLabel("Kullanıcı adı")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByLabel("Şifre")).toHaveAttribute("aria-invalid", "true");
  await expect(page).toHaveURL(/\/kayit$/);

  // Signed-in pages redirect to sign-in.
  await page.goto("/lobi");
  await expect(page).toHaveURL(/\/giris\?sonra=%2Flobi$/);
  await page.getByLabel("Kullanıcı adı").fill("nobody_here");
  await page.getByLabel("Şifre").fill("wrong-password-123");
  await page.getByRole("button", { name: "Giriş yap" }).click();
  await expect(page.getByRole("alert")).toContainText("Kullanıcı adı veya şifre hatalı");
});

test("two players meet in a private room", async ({ browser }) => {
  owner = await register(browser, "ayse", "Ayşe");
  guest = await register(browser, "cagri", "Çağrı");

  // Owner creates a private room for the test game.
  await owner.page.getByLabel("Oyun").selectOption("fixture");
  await owner.page.getByLabel("Masa adı").fill("Cuma akşamı");
  await owner.page.getByLabel("Özel").check();
  await owner.page.getByRole("button", { name: "Masayı kur" }).click();
  await expect(owner.page).toHaveURL(/\/oda\/[A-Z0-9]{6}$/);
  code = (await owner.page.getByTestId("room-code").textContent())?.trim() ?? "";
  expect(code).toMatch(/^[A-Z0-9]{6}$/);

  // Private rooms are not listed; an invalid code is rejected with a message.
  await expect(guest.page.getByText("Cuma akşamı")).toHaveCount(0);
  await guest.page.getByLabel("Oda kodu").fill("ABC");
  await guest.page.getByRole("button", { name: "Masaya otur" }).click();
  await expect(guest.page.getByRole("alert")).toContainText("6 karakter");

  await guest.page.getByLabel("Oda kodu").fill(code.toLowerCase());
  await guest.page.getByRole("button", { name: "Masaya otur" }).click();
  await expect(guest.page).toHaveURL(new RegExp(`/oda/${code}$`));

  // Both see each other online, not ready.
  for (const p of [owner, guest]) {
    await expect(seat(p.page, owner.username)).toHaveAttribute("data-online", "true");
    await expect(seat(p.page, guest.username)).toHaveAttribute("data-online", "true");
    await expect(seat(p.page, guest.username)).toHaveAttribute("data-ready", "false");
  }

  // Only the owner gets the start control and settings.
  await expect(guest.page.getByRole("button", { name: "Oyunu başlat" })).toHaveCount(0);
  await expect(guest.page.getByText("Oyunu oda sahibi başlatır.")).toBeVisible();
  await expect(guest.page.getByRole("heading", { name: "Masa ayarları" })).toHaveCount(0);
  await expect(owner.page.getByRole("button", { name: "Oyunu başlat" })).toBeDisabled();

  // Readiness propagates live.
  await guest.page.getByRole("button", { name: "Hazırım" }).click();
  await expect(seat(owner.page, guest.username)).toHaveAttribute("data-ready", "true");
});

test("a disconnected player keeps their seat and comes back to it", async () => {
  const seatBefore = await seat(owner.page, guest.username).evaluate((el) =>
    [...(el.closest("ul")?.children ?? [])].indexOf(el.closest("li") as Element),
  );
  await guest.page.goto("about:blank");
  await expect(seat(owner.page, guest.username)).toHaveAttribute("data-online", "false");

  await guest.page.goto(`/oda/${code}`);
  await expect(seat(owner.page, guest.username)).toHaveAttribute("data-online", "true");
  const seatAfter = await seat(owner.page, guest.username).evaluate((el) =>
    [...(el.closest("ul")?.children ?? [])].indexOf(el.closest("li") as Element),
  );
  expect(seatAfter).toBe(seatBefore);
  // Readiness survives the reconnect within the grace period.
  await expect(seat(guest.page, guest.username)).toHaveAttribute("data-ready", "true");
});

test("a full game where each browser sees only its own hand", async () => {
  await owner.page.getByRole("button", { name: "Hazırım" }).click();
  const start = owner.page.getByRole("button", { name: "Oyunu başlat" });
  await expect(start).toBeEnabled();
  await start.click();

  await expect(owner.page.getByTestId("fixture-table")).toBeVisible();
  await expect(guest.page.getByTestId("fixture-table")).toBeVisible();
  await expect(owner.page.getByTestId("hand-card")).toHaveCount(4);
  await expect(guest.page.getByTestId("hand-card")).toHaveCount(4);

  const ownerHand = await hand(owner.page);
  const guestHand = await hand(guest.page);
  expect(ownerHand.filter((c) => guestHand.includes(c))).toEqual([]);

  // Neither page's game payloads ever expose the other hand: the page only knows card counts.
  const pages = [owner.page, guest.page];
  for (let step = 0; step < 40; step++) {
    if (await owner.page.getByTestId("game-result").isVisible()) break;
    let acted = false;
    for (const page of pages) {
      if ((await page.getByTestId("turn-indicator").textContent())?.trim() !== "Sıra sende") continue;
      const bid = page.getByRole("button", { name: / de$/ }).first();
      if (await bid.isVisible()) await bid.click();
      else await page.locator('[data-testid="hand-card"]:enabled').first().click();
      acted = true;
      await page.waitForTimeout(150);
      break;
    }
    if (!acted) await owner.page.waitForTimeout(150);
  }

  for (const page of pages) {
    await expect(page.getByTestId("game-result")).toContainText("Oyun bitti");
    await expect(page.getByTestId("game-result")).toContainText("Kazanan");
  }
  // Network level, for both players and both transports: no raw state keys, and every hand that
  // reached a browser contains only that player's own cards.
  const checks: [Player, number[], number[]][] = [
    [owner, ownerHand, guestHand],
    [guest, guestHand, ownerHand],
  ];
  for (const [player, own, other] of checks) {
    const traffic = await trafficOf(player);
    const handsSeen = traffic.flatMap((payload) =>
      [...payload.matchAll(/"hand":\[([0-9,]*)\]/g)].map((m) => (m[1] ?? "").split(",").filter(Boolean).map(Number)),
    );
    expect(handsSeen.length).toBeGreaterThan(0);
    for (const cards of handsSeen) {
      expect(cards.every((c) => own.includes(c))).toBe(true);
      expect(cards.some((c) => other.includes(c))).toBe(false);
    }
    for (const payload of traffic) {
      expect(payload).not.toContain('"hands":');
      expect(payload).not.toContain('"deck":');
      expect(payload).not.toContain('"state":');
    }
  }

  // The room is back to waiting; players must ready up again.
  await expect(owner.page.getByRole("button", { name: "Hazırım" })).toBeVisible();
});

test("profile update and sign-out", async () => {
  await guest.page.getByRole("link", { name: "Profil" }).click();
  const name = guest.page.getByRole("textbox", { name: "Görünen ad" });
  await name.fill("Çağrı Bey");
  await guest.page.getByRole("button", { name: "Kaydet" }).click();
  await expect(guest.page.getByText("Görünen ad güncellendi.")).toBeVisible();

  // The new name reaches the other player's room view.
  await expect(seat(owner.page, guest.username)).toContainText("Çağrı Bey");

  await guest.page.getByRole("button", { name: "Çıkış" }).click();
  await expect(guest.page).toHaveURL(/\/$/);
  await guest.page.goto("/profil");
  await expect(guest.page).toHaveURL(/\/giris/);
});
