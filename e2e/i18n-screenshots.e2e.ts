import { type Browser, type BrowserContext, expect, type Page, test } from "@playwright/test";
import { PASSWORD } from "./helpers.ts";

/**
 * Release screenshots of both languages (Phase 6E). Runs only when I18N_SCREENSHOTS names an output
 * directory; otherwise it is skipped, so the normal suite is unaffected.
 */
const OUT = process.env.I18N_SCREENSHOTS;
test.skip(!OUT, "set I18N_SCREENSHOTS=<dir> to write screenshots");
test.describe.configure({ mode: "serial" });

const suffix = Date.now().toString(36).slice(-6);
const LANGS = [
  { code: "tr", locale: "tr-TR" },
  { code: "en", locale: "en-GB" },
] as const;

async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: false });
}

async function signUp(
  browser: Browser,
  locale: string,
  name: string,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ locale, viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const tr = locale.startsWith("tr");
  await page.goto("/kayit");
  await page.getByLabel(tr ? "Kullanıcı adı" : "Username").fill(`${name}_${suffix}`);
  await page.getByLabel(tr ? "Görünen ad" : "Display name").fill(name);
  await page.getByLabel(tr ? "Şifre" : "Password").fill(PASSWORD);
  await page.getByRole("checkbox", { name: tr ? /Kullanım Koşulları/ : /Terms of Service/ }).check();
  await page.getByRole("checkbox", { name: tr ? /18 yaşında/ : /at least 18/ }).check();
  await page.getByRole("button", { name: tr ? "Hesap oluştur" : "Create account" }).click();
  await expect(page).toHaveURL(/\/lobi$/, { timeout: 20_000 });
  return { context, page };
}

async function table(owner: Page, guests: Page[], tr: boolean, gameId: string): Promise<void> {
  await owner.goto("/lobi");
  await owner
    .getByRole("button", { name: tr ? "Masa kur" : "Create table", exact: true })
    .first()
    .click();
  const dialog = owner.getByRole("dialog");
  await dialog.getByLabel(tr ? "Oyun" : "Game").selectOption(gameId);
  await dialog.getByLabel(tr ? "Özel" : "Private").check();
  const capacity = dialog.getByLabel(tr ? "Oyuncu sayısı" : "Number of players");
  if (await capacity.isVisible()) await capacity.selectOption(String(guests.length + 1));
  await dialog.getByRole("button", { name: tr ? "Masayı kur" : "Create table" }).click();
  await expect(owner).toHaveURL(/\/oda\/[A-Z0-9]{6}$/);
  const code = (await owner.getByTestId("room-code").textContent())?.trim() ?? "";
  for (const g of guests) {
    await g.goto("/lobi");
    await g.getByRole("button", { name: tr ? "Kodla katıl" : "Join with code" }).click();
    await g.getByLabel(tr ? "Oda kodu" : "Room code").fill(code);
    await g.getByRole("button", { name: tr ? "Masaya otur" : "Take a seat" }).click();
  }
  for (const p of [owner, ...guests]) await p.getByRole("button", { name: tr ? "Hazırım" : "I'm ready" }).click();
  await owner.getByRole("button", { name: tr ? "Oyunu başlat" : "Start game" }).click();
  for (const p of [owner, ...guests]) await expect(p.getByTestId("game-table")).toBeVisible();
}

async function leaveAll(pages: Page[], tr: boolean): Promise<void> {
  for (const p of pages) {
    await p.getByRole("button", { name: tr ? "Masadan ayrıl" : "Leave table" }).click();
    await p
      .getByRole("dialog")
      .getByRole("button", { name: tr ? "Evet, ayrıl" : "Yes, leave" })
      .click();
    await expect(p).toHaveURL(/\/lobi$/);
  }
}

for (const { code, locale } of LANGS) {
  const tr = code === "tr";
  test(`screenshots ${code}`, async ({ browser }) => {
    test.setTimeout(300_000);
    const anon = await browser.newContext({ locale, viewport: { width: 1280, height: 800 } });
    const pub = await anon.newPage();
    await pub.goto("/");
    await shot(pub, `i18n-${code}-landing`);
    await pub.goto(tr ? "/yasal" : "/en/legal");
    await shot(pub, `i18n-${code}-legal`);
    await pub.goto("/nasil-oynanir#tavla");
    await shot(pub, `i18n-${code}-how-to-play`);
    await anon.close();

    const a = await signUp(browser, locale, `sa${code}`);
    await shot(a.page, `i18n-${code}-lobby`);
    await a.page.goto("/profil");
    await shot(a.page, `i18n-${code}-account`);

    // Two-player games: Chess and Tavla.
    const b = await signUp(browser, locale, `sb${code}`);
    for (const game of ["satranc", "tavla"]) {
      await table(a.page, [b.page], tr, game);
      await shot(a.page, `i18n-${code}-${game}`);
      await leaveAll([a.page, b.page], tr);
    }
    // Four-player games: Okey and Batak, then the phone layout of Batak.
    const c = await signUp(browser, locale, `sc${code}`);
    const d = await signUp(browser, locale, `sd${code}`);
    for (const game of ["okey", "ihaleli-batak"]) {
      await table(a.page, [b.page, c.page, d.page], tr, game);
      await shot(a.page, `i18n-${code}-${game}`);
      if (game === "ihaleli-batak") {
        await a.page.setViewportSize({ width: 390, height: 780 });
        await shot(a.page, `i18n-${code}-batak-mobile`);
        await a.page.setViewportSize({ width: 1280, height: 800 });
      }
      await leaveAll([a.page, b.page, c.page, d.page], tr);
    }
    for (const p of [a, b, c, d]) await p.context.close();
  });
}
