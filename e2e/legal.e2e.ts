import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { PASSWORD, type Player, register } from "./helpers.ts";

/**
 * Phase 6D: public legal documents (Turkish and English), registration declarations, the existing-user
 * transition and the browser-storage audit. Set PRIVACY_SCREENSHOTS to a directory to capture screenshots.
 */

const DOCS = [
  { tr: "/yasal/gizlilik", en: "/en/legal/privacy", trTitle: "Gizlilik Politikası", enTitle: "Privacy Policy" },
  { tr: "/yasal/kvkk", en: "/en/legal/kvkk", trTitle: "KVKK Aydınlatma Metni", enTitle: "KVKK Information Notice" },
  { tr: "/yasal/kosullar", en: "/en/legal/terms", trTitle: "Kullanım Koşulları", enTitle: "Terms of Service" },
  {
    tr: "/yasal/cerezler",
    en: "/en/legal/cookies",
    trTitle: "Çerez ve Tarayıcı Depolama Politikası",
    enTitle: "Cookie and Browser Storage Policy",
  },
  { tr: "/yasal/topluluk", en: "/en/legal/community", trTitle: "Topluluk Kuralları", enTitle: "Community Guidelines" },
  { tr: "/veri-talepleri", en: "/en/legal/requests", trTitle: "Veri talepleri", enTitle: "Personal data requests" },
] as const;

const open: Player[] = [];
test.afterEach(async () => {
  for (const p of open.splice(0)) await p.context.close();
});

async function scan(page: Page, label: string) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(
    result.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`),
    label,
  ).toEqual([]);
}

async function shot(page: Page, name: string) {
  const dir = process.env.PRIVACY_SCREENSHOTS;
  if (dir && test.info().project.name === "chromium")
    await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
}

/** A short unique base: the register helper appends `_<suffix>` and usernames are at most 20 characters. */
const unique = () => `lg${Math.random().toString(36).slice(2, 8)}`;

test("legal documents are public in Turkish and English, labelled as drafts", async ({ page }) => {
  await page.goto("/yasal");
  await expect(page.getByRole("heading", { level: 1, name: "Yasal metinler" })).toBeVisible();
  await expect(page.locator("main [lang='tr']").first()).toBeVisible();
  await scan(page, "index tr");
  await shot(page, "legal-index-tr");

  for (const doc of DOCS) {
    for (const locale of ["tr", "en"] as const) {
      await page.goto(doc[locale]);
      const title = locale === "tr" ? doc.trTitle : doc.enTitle;
      await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
      await expect(page.locator("article")).toHaveAttribute("lang", locale);
      // Unapproved: the page says so, and no review note is hidden.
      await expect(page.getByText(locale === "tr" ? "Taslak metin" : "Draft text")).toBeVisible();
      await expect(page.getByText(locale === "tr" ? "İnceleme gerekli" : "Review required").first()).toBeVisible();
      await expect(
        page.getByRole("heading", { level: 2, name: locale === "tr" ? "İçindekiler" : "Contents" }),
      ).toBeVisible();
      await scan(page, `${doc[locale]}`);
    }
  }
  await page.goto("/en/legal/privacy");
  await shot(page, "legal-privacy-en");
  await page.goto("/yasal/gizlilik");
  await shot(page, "legal-privacy-tr");
});

test("language switch keeps the document", async ({ page }) => {
  await page.goto("/yasal/kosullar");
  await page.getByRole("link", { name: "English" }).first().click();
  await expect(page).toHaveURL(/\/en\/legal\/terms$/);
  await page.getByRole("link", { name: "Türkçe" }).first().click();
  await expect(page).toHaveURL(/\/yasal\/kosullar$/);
});

test("without operator configuration the controller section says so", async ({ page }) => {
  await page.goto("/yasal/gizlilik");
  await expect(page.getByText("henüz yapılandırılmadı")).toBeVisible();
  await page.goto("/en/legal/kvkk");
  await expect(page.getByText("not configured yet")).toBeVisible();
});

test("an unknown document or version is a not-found page", async ({ page }) => {
  await page.goto("/yasal/yok");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByText("Draft text")).toHaveCount(0);
  await page.goto("/yasal/gizlilik/1999-01-01");
  await expect(page.getByRole("heading", { name: "Gizlilik Politikası" })).toHaveCount(0);
});

test("legal links on login, registration, landing and the footer", async ({ page }) => {
  for (const path of ["/", "/giris", "/kayit"]) {
    await page.goto(path);
    const footer = page.getByRole("contentinfo");
    await expect(footer.getByRole("link", { name: "Gizlilik" })).toHaveAttribute("href", "/yasal/gizlilik");
    await expect(footer.getByRole("link", { name: "Koşullar" })).toHaveAttribute("href", "/yasal/kosullar");
    await expect(footer.getByRole("link", { name: "Veri talepleri" })).toHaveAttribute("href", "/veri-talepleri");
  }
  await page.goto("/giris");
  await page.getByRole("main").getByRole("link", { name: "Yasal metinler" }).click();
  await expect(page).toHaveURL(/\/yasal$/);
});

test("registration: two separate unticked declarations, notices linked without a checkbox", async ({ page }) => {
  await page.goto("/kayit");
  const terms = page.getByRole("checkbox", { name: /Kullanım Koşulları/ });
  const adult = page.getByRole("checkbox", { name: /18 yaşında/ });
  await expect(terms).not.toBeChecked();
  await expect(adult).not.toBeChecked();
  await expect(page.getByRole("checkbox")).toHaveCount(2);
  await expect(page.getByRole("link", { name: "Gizlilik Politikası" }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "KVKK Aydınlatma Metni" }).first()).toBeVisible();
  await expect(page.getByText("onay istenmez")).toBeVisible();
  await shot(page, "registration-declarations");
  await scan(page, "registration with declarations");

  const username = unique();
  await page.getByLabel("Kullanıcı adı").fill(username);
  await page.getByLabel("Görünen ad").fill("Beyan");
  await page.getByLabel("Şifre").fill(PASSWORD);

  // Nothing ticked.
  await page.getByRole("button", { name: "Hesap oluştur" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Kullanım Koşulları" })).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "18 yaşında" })).toBeVisible();
  await expect(page).toHaveURL(/\/kayit$/);

  // Only the terms: still refused, and ticking one never ticks the other.
  await terms.check();
  await expect(adult).not.toBeChecked();
  await page.getByRole("button", { name: "Hesap oluştur" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "18 yaşında" })).toBeVisible();
  await expect(page).toHaveURL(/\/kayit$/);

  await adult.check();
  await page.getByRole("button", { name: "Hesap oluştur" }).click();
  await expect(page).toHaveURL(/\/lobi$/);
});

test("registration: the declarations are keyboard operable", async ({ page, browserName }) => {
  await page.goto("/kayit");
  const terms = page.getByRole("checkbox", { name: /Kullanım Koşulları/ });
  const adult = page.getByRole("checkbox", { name: /18 yaşında/ });
  await terms.focus();
  await page.keyboard.press("Space");
  await expect(terms).toBeChecked();
  await expect(adult).not.toBeChecked();
  // Chromium and Firefox stop on the Terms link inside the label first. WebKit on macOS leaves links and
  // checkboxes out of the Tab order (an operating system setting), so focus is moved there directly.
  if (browserName === "webkit") await adult.focus();
  for (let i = 0; i < 3 && !(await adult.evaluate((el) => el === document.activeElement)); i++) {
    await page.keyboard.press("Tab");
  }
  await expect(adult).toBeFocused();
  await page.keyboard.press("Space");
  await expect(adult).toBeChecked();
  if (browserName !== "webkit") {
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Hesap oluştur" })).toBeFocused();
  }
});

test("the browser stores only the session cookie and the local preferences", async ({ browser }) => {
  const player = await register(browser, unique(), "Depo");
  open.push(player);
  const { page, context } = player;
  for (const path of ["/lobi", "/profil", "/yasal/cerezler", "/en/legal/cookies", "/veri-talepleri"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
  }
  await page.goto("/profil");
  await page
    .getByLabel(/Ses/)
    .first()
    .click()
    .catch(() => undefined);

  const cookies = (await context.cookies()).map((c) => c.name);
  expect(
    cookies.every((name) => /^(__Secure-)?magdurlar\.session_token$/.test(name)),
    cookies.join(","),
  ).toBe(true);
  const storage = await page.evaluate(async () => ({
    local: Object.keys(localStorage),
    session: Object.keys(sessionStorage),
    idb: (await indexedDB.databases()).map((d) => d.name),
    workers: (await navigator.serviceWorker.getRegistrations()).length,
    caches: await caches.keys(),
  }));
  expect(
    storage.local.every((key) => key === "mg.prefs.v1"),
    storage.local.join(","),
  ).toBe(true);
  expect(storage.session).toEqual([]);
  expect(storage.idb).toEqual([]);
  expect(storage.workers).toBe(0);
  expect(storage.caches).toEqual([]);

  // The policy names exactly this storage.
  await page.goto("/yasal/cerezler");
  await expect(page.getByRole("cell", { name: /magdurlar\.session_token/ })).toBeVisible();
  await expect(page.getByRole("cell", { name: "mg.prefs.v1" })).toBeVisible();
  // No consent banner.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /kabul|accept/i })).toHaveCount(0);
});

async function pendingTerms(page: Page) {
  let accepted = false;
  await page.route("**/api/me/legal", async (route) => {
    await route.fulfill({
      json: {
        requiredTermsVersion: "2027-03-01",
        currentTermsVersion: "2027-03-01",
        termsSatisfied: accepted,
        acceptedTermsVersion: accepted ? "2027-03-01" : null,
        acceptedAt: accepted ? "2027-03-02T10:00:00.000Z" : null,
        adultDeclared: accepted,
        notices: { privacy: "2027-03-01", kvkk: "2027-03-01" },
      },
    });
  });
  await page.route("**/api/me/legal/accept", async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    expect(body.acceptedTermsVersion).toBe("2027-03-01");
    expect(body.adultConfirmed).toBe(true);
    accepted = true;
    await route.fulfill({
      json: {
        requiredTermsVersion: "2027-03-01",
        currentTermsVersion: "2027-03-01",
        termsSatisfied: true,
        acceptedTermsVersion: "2027-03-01",
        acceptedAt: "2027-03-02T10:00:00.000Z",
        adultDeclared: true,
        notices: { privacy: "2027-03-01", kvkk: "2027-03-01" },
      },
    });
  });
}

test("an existing account with pending terms sees a banner, not a gate", async ({ browser }) => {
  const player = await register(browser, unique(), "Eski");
  open.push(player);
  const { page } = player;
  await pendingTerms(page);
  await page.goto("/lobi");
  const banner = page.getByText("Kullanım Koşulları güncellendi");
  await expect(banner).toBeVisible();
  await shot(page, "terms-banner");

  // Privacy controls, sign-out and the lobby all stay reachable.
  await page.getByRole("link", { name: "Gözden geçir" }).click();
  await expect(page).toHaveURL(/\/profil#kosullar$/);
  await expect(page.getByRole("region", { name: "Yasal metinler" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Verilerimi indir" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Hesabımı sil" })).toBeVisible();
  await expect(page.getByRole("banner").getByRole("button", { name: "Çıkış" })).toBeVisible();
  await scan(page, "profile with pending terms");
  await shot(page, "terms-panel");

  // Both declarations are separate and unticked; one is not enough.
  const panel = page.getByRole("region", { name: "Yasal metinler" });
  await expect(panel.getByRole("checkbox")).toHaveCount(2);
  await expect(panel.getByRole("checkbox", { name: /kabul ediyorum/ })).not.toBeChecked();
  await expect(panel.getByRole("checkbox", { name: /18 yaşında/ })).not.toBeChecked();
  await panel.getByRole("checkbox", { name: /kabul ediyorum/ }).check();
  await panel.getByRole("checkbox", { name: /18 yaşında/ }).check();
  await panel.getByRole("button", { name: "Kabul et" }).click();
  await expect(panel.getByText("Güncel koşullar kabul edilmiş.")).toBeVisible();
  await page.goto("/lobi");
  await expect(page.getByText("Kullanım Koşulları güncellendi")).toHaveCount(0);
});

test("while only drafts exist nothing is requested of existing accounts", async ({ browser }) => {
  const player = await register(browser, unique(), "Taslak");
  open.push(player);
  await player.page.goto("/lobi");
  await expect(player.page.getByText("Kullanım Koşulları güncellendi")).toHaveCount(0);
  await player.page.goto("/profil");
  await expect(player.page.getByText("onaylı bir Kullanım Koşulları sürümü yok")).toBeVisible();
});

async function noHorizontalScroll(page: Page, label: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, label).toBeLessThanOrEqual(0);
}

test("mobile layout: no page-level horizontal scroll, tables scroll inside their container", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 800 } });
  const page = await context.newPage();
  try {
    for (const doc of DOCS) {
      for (const locale of ["tr", "en"] as const) {
        await page.goto(doc[locale]);
        await noHorizontalScroll(page, doc[locale]);
      }
    }
    await page.goto("/yasal/gizlilik");
    await shot(page, "legal-privacy-tr-mobile");
    await page.goto("/en/legal/cookies");
    await shot(page, "legal-cookies-en-mobile");
    await page.goto("/kayit");
    await noHorizontalScroll(page, "registration");
    await shot(page, "registration-mobile");
    await scan(page, "registration mobile");
  } finally {
    await context.close();
  }
});

test("keyboard: contents links jump to their section and the skip link works", async ({ page, browserName }) => {
  // WebKit leaves links out of the Tab order unless the operating system setting says otherwise.
  test.skip(browserName === "webkit", "WebKit does not Tab to links by default");
  await page.goto("/yasal/gizlilik");
  // The document is a lazily loaded route: pressing Tab before it has rendered can lose the focus when the page
  // content replaces the loading state (seen once on a slow CI runner). Wait for the page first.
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "İçeriğe atla" })).toBeFocused();
  const toc = page.getByRole("navigation", { name: "İçindekiler" }).getByRole("link").nth(2);
  await toc.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#h-/);
});
