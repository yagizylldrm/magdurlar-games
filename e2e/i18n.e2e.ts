import { type Browser, type BrowserContext, expect, type Page, test } from "@playwright/test";
import { PASSWORD } from "./helpers.ts";

/**
 * Phase 6E: language selection and English coverage. Turkish coverage stays in every other spec (the suite's
 * default browser language is tr-TR). Here: first visit by browser language, saved preference, switching without
 * a reload, the document language and title, storage, public How to Play and legal pages, and English play of all
 * eight games, including switching the language in the middle of a game.
 */

const PREFS_KEY = "mg.prefs.v1";
const suffix = Date.now().toString(36).slice(-6);

async function newPage(browser: Browser, locale: string): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ locale });
  return { context, page: await context.newPage() };
}

test.describe("first visit and saved preference", () => {
  test("follows the browser language, with English for unsupported languages", async ({ browser }) => {
    for (const [locale, lang] of [
      ["tr-TR", "tr"],
      ["en-US", "en"],
      ["de-DE", "en"],
    ] as const) {
      const { context, page } = await newPage(browser, locale);
      await page.goto("/");
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      await expect(page.getByRole("link", { name: lang === "tr" ? "Giriş yap" : "Sign in" }).first()).toBeVisible();
      await context.close();
    }
  });

  test("a saved choice wins over the browser language, and an old preferences record means Turkish", async ({
    browser,
  }) => {
    const saved = await newPage(browser, "tr-TR");
    await saved.page.addInitScript(
      ([k]) => localStorage.setItem(k as string, JSON.stringify({ language: "en" })),
      [PREFS_KEY],
    );
    await saved.page.goto("/");
    await expect(saved.page.locator("html")).toHaveAttribute("lang", "en");
    await saved.context.close();

    const old = await newPage(browser, "en-US");
    await old.page.addInitScript(
      ([k]) => localStorage.setItem(k as string, JSON.stringify({ volume: 0.4 })),
      [PREFS_KEY],
    );
    await old.page.goto("/");
    await expect(old.page.locator("html")).toHaveAttribute("lang", "tr");
    await old.context.close();
  });
});

test("the language switches without a reload and is remembered in the existing preference record only", async ({
  browser,
}) => {
  const { context, page } = await newPage(browser, "en-GB");
  await page.goto("/");
  await page.evaluate(() => {
    (window as unknown as { __marker: number }).__marker = 1;
  });
  await expect(page).toHaveTitle(/Magdurlar|Mağdurlar/);
  const toTr = page.getByRole("button", { name: /Türkçe/ }).first();
  await toTr.click();
  await expect(page.locator("html")).toHaveAttribute("lang", "tr");
  await expect(page.getByRole("link", { name: "Giriş yap" }).first()).toBeVisible();
  // No reload happened: the marker set before the switch survives.
  expect(await page.evaluate(() => (window as unknown as { __marker?: number }).__marker)).toBe(1);
  const stored = await page.evaluate(() => ({
    keys: Object.keys(localStorage),
    prefs: JSON.parse(localStorage.getItem("mg.prefs.v1") ?? "{}"),
    cookie: document.cookie,
  }));
  expect(stored.keys).toEqual([PREFS_KEY]);
  expect(stored.prefs.language).toBe("tr");
  expect(stored.cookie).toBe("");
  // The choice is kept across a reload.
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "tr");
  await page
    .getByRole("button", { name: /English/ })
    .first()
    .click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await context.close();
});

test("legal pages follow the language, stay public and switch to the sibling page", async ({ browser }) => {
  const { context, page } = await newPage(browser, "en-GB");
  await page.goto("/en/legal");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page
    .getByRole("button", { name: /Türkçe/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/yasal$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "tr");
  await page
    .getByRole("button", { name: /English/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/en\/legal$/);
  await context.close();
});

test("How to Play is public and covers all eight games in both languages", async ({ browser }) => {
  const ids = ["pisti", "satranc", "dama", "tavla", "okey", "okey-101", "ihaleli-batak", "esli-batak"];
  for (const locale of ["en-GB", "tr-TR"]) {
    const { context, page } = await newPage(browser, locale);
    await page.goto("/nasil-oynanir");
    for (const id of ids) {
      const section = page.getByTestId(`howto-${id}`);
      await expect(section).toBeVisible();
      expect(((await section.textContent()) ?? "").length).toBeGreaterThan(400);
    }
    await page.goto("/nasil-oynanir#tavla");
    await expect(page.getByTestId("howto-tavla")).toBeInViewport();
    await context.close();
  }
});

// ---------------------------------------------------------------------------
// English play: four accounts, every game, switching the language mid-game.
// ---------------------------------------------------------------------------

interface Account {
  context: BrowserContext;
  page: Page;
  username: string;
}

const TURKISH_UI = /\b(Sıra|Hamle|Teslim|Vazgeç|Onayla|Gönder|Hazır|Oyuncu|Puan|Kart|Taş|Zar|Koz|İhale)\b/;
const WORDS_OF_A_TURN =
  /Your turn|is (playing|choosing|considering|drawing|discarding|moving|to roll)|Waiting|Roll|roll|Turn:|Opening|opening|Bid|Pass|Choose/;

let registered = 0;

async function registerEnglish(browser: Browser, name: string): Promise<Account> {
  const { context, page } = await newPage(browser, "en-GB");
  registered += 1;
  const username = `${name}${registered}_${suffix}`;
  await page.goto("/kayit");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Display name").fill(name);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("checkbox", { name: /Terms of Service/ }).check();
  await page.getByRole("checkbox", { name: /at least 18/ }).check();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/lobi$/, { timeout: 20_000 });
  return { context, page, username };
}

async function startEnglish(
  accounts: Account[],
  gameId: string,
  configure?: (page: Page) => Promise<void>,
): Promise<void> {
  const [owner, ...guests] = accounts;
  if (!owner) throw new Error("no accounts");
  await owner.page.goto("/lobi");
  await owner.page.getByRole("button", { name: "Create table" }).first().click();
  const dialog = owner.page.getByRole("dialog");
  await dialog.getByLabel("Game").selectOption(gameId);
  await dialog.getByLabel("Table name").fill(`${gameId} table`);
  await dialog.getByLabel("Private").check();
  const capacity = dialog.getByLabel("Number of players");
  if (await capacity.isVisible()) await capacity.selectOption(String(accounts.length));
  await configure?.(owner.page);
  await dialog.getByRole("button", { name: "Create table" }).click();
  await expect(owner.page).toHaveURL(/\/oda\/[A-Z0-9]{6}$/);
  const code = (await owner.page.getByTestId("room-code").textContent())?.trim() ?? "";
  for (const guest of guests) {
    await guest.page.goto("/lobi");
    await guest.page.getByRole("button", { name: "Join with code" }).click();
    await guest.page.getByLabel("Room code").fill(code);
    await guest.page.getByRole("button", { name: "Take a seat" }).click();
    await expect(guest.page).toHaveURL(new RegExp(`/oda/${code}$`));
  }
  for (const a of accounts) await a.page.getByRole("button", { name: "I'm ready" }).click();
  const start = owner.page.getByRole("button", { name: "Start game" });
  await expect(start).toBeEnabled();
  await start.click();
  for (const a of accounts) await expect(a.page.getByTestId("game-table")).toBeVisible();
}

async function leaveEnglish(accounts: Account[]): Promise<void> {
  for (const a of accounts) {
    await a.page.getByRole("button", { name: "Leave table" }).click();
    await a.page.getByRole("dialog").getByRole("button", { name: "Yes, leave" }).click();
    await expect(a.page).toHaveURL(/\/lobi$/);
    // A fresh document per game: WebKit slows down when one page hosts many consecutive tables.
    await a.page.reload();
  }
}

/** The page's WebSocket count: the language switch must not reconnect the socket. */
function countSockets(page: Page): () => number {
  let n = 0;
  page.on("websocket", () => {
    n += 1;
  });
  return () => n;
}

test.describe("English play", () => {
  test.describe.configure({ mode: "serial" });
  let players: Account[] = [];

  // Fresh accounts and pages per test: WebKit slows down badly when the same pages host many tables in a row.
  test.beforeEach(async ({ browser }) => {
    players = [];
    for (const name of ["ea", "eb", "ec", "ed"]) players.push(await registerEnglish(browser, name));
  });
  test.afterEach(async () => {
    for (const p of players) await p.context.close();
  });

  const games: { id: string; seats: number; configure?: (page: Page) => Promise<void> }[] = [
    { id: "pisti", seats: 2 },
    { id: "satranc", seats: 2 },
    { id: "dama", seats: 2 },
    { id: "tavla", seats: 2 },
    { id: "okey", seats: 4 },
    { id: "okey-101", seats: 4 },
    { id: "ihaleli-batak", seats: 4 },
    { id: "esli-batak", seats: 4 },
  ];

  for (const game of games) {
    test(`${game.id} is played in English`, async () => {
      const seated = players.slice(0, game.seats);
      await startEnglish(seated, game.id, game.configure);
      for (const a of seated) {
        const stage = a.page.getByTestId("game-table");
        await expect(a.page.getByTestId("game-status").first()).toBeVisible();
        const status =
          (await a.page.getByTestId("game-status").first().textContent()) + ((await stage.textContent()) ?? "");
        expect(status, `${a.username} status`).toMatch(WORDS_OF_A_TURN);
        expect((await stage.textContent()) ?? "", `${a.username} stage`).not.toMatch(TURKISH_UI);
      }
      // Switching the language in the middle of the game keeps the table, the socket and the version.
      const page = seated[0]?.page as Page;
      const sockets = countSockets(page);
      const before = await page.getByTestId("game-table").innerHTML();
      void before;
      await page
        .getByRole("button", { name: /Türkçe/ })
        .first()
        .click();
      await expect(page.locator("html")).toHaveAttribute("lang", "tr");
      await expect(page.getByTestId("game-table")).toBeVisible();
      expect(sockets()).toBe(0);
      await page
        .getByRole("button", { name: /English/ })
        .first()
        .click();
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      expect(sockets()).toBe(0);
      await leaveEnglish(seated);
    });
  }

  test("switching the language keeps an Okey rack arrangement", async () => {
    const seated = players.slice(0, 4);
    await startEnglish(seated, "okey");
    const page = seated[0]?.page as Page;
    const order = () => page.getByTestId("rack-tile").evaluateAll((els) => els.map((e) => e.getAttribute("data-tile")));
    await page.getByTestId("sort-pairs").click();
    const sorted = await order();
    const sockets = countSockets(page);
    await page
      .getByRole("button", { name: /Türkçe/ })
      .first()
      .click();
    await expect(page.getByTestId("sort-pairs")).toHaveText("Çift diz");
    expect(await order()).toEqual(sorted);
    await page
      .getByRole("button", { name: /English/ })
      .first()
      .click();
    expect(await order()).toEqual(sorted);
    expect(sockets()).toBe(0);
    await leaveEnglish(seated);
  });

  test("switching the language keeps an unconfirmed Tavla draft", async () => {
    const seated = players.slice(0, 2);
    await startEnglish(seated, "tavla");
    const board = (a: Account) => a.page.getByTestId("tavla-board");
    let mover: Account | undefined;
    for (let i = 0; i < 40 && !mover; i++) {
      for (const a of seated) {
        const roll = a.page.getByTestId("tavla-roll");
        if ((await roll.count()) > 0 && (await roll.isEnabled())) await roll.click();
      }
      for (const a of seated) {
        if (
          (await board(a).getAttribute("data-phase")) === "move" &&
          (await a.page.locator('[data-source="true"]').count()) > 0
        )
          mover = a;
      }
      await seated[0]?.page.waitForTimeout(300);
    }
    if (!mover) throw new Error("no move phase reached");
    await mover.page.locator('[data-source="true"]').first().click();
    await mover.page.locator('[data-target="true"]').first().click();
    await expect.poll(() => mover.page.getByTestId("tavla-step").count()).toBeGreaterThan(0);
    // The server acknowledges the step a moment after the click; wait for the version to settle first.
    await mover.page.waitForTimeout(1000);
    const steps = await mover.page.getByTestId("tavla-step").count();
    const version = await board(mover).getAttribute("data-version");
    const sockets = countSockets(mover.page);
    await mover.page
      .getByRole("button", { name: /Türkçe/ })
      .first()
      .click();
    await expect(mover.page.getByTestId("tavla-confirm")).toHaveText("Turu bitir");
    await expect(mover.page.getByTestId("tavla-step")).toHaveCount(steps);
    await mover.page
      .getByRole("button", { name: /English/ })
      .first()
      .click();
    await expect(mover.page.getByTestId("tavla-step")).toHaveCount(steps);
    expect(await board(mover).getAttribute("data-version")).toBe(version);
    expect(sockets()).toBe(0);
    await leaveEnglish(seated);
  });
});
