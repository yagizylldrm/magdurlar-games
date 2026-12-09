import { readFile } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { type Browser, type BrowserContextOptions, expect, type Page, test } from "@playwright/test";
import { createRoomAndStart, PASSWORD, type Player, register } from "./helpers.ts";

/** Account and Privacy Center in real browsers. Set PRIVACY_SCREENSHOTS to a directory to also capture it. */

const open: Player[] = [];
const extra: { close(): Promise<void> }[] = [];
test.afterEach(async () => {
  for (const p of open.splice(0)) await p.context.close();
  for (const c of extra.splice(0)) await c.close();
});

const reg = async (browser: Browser, base: string, name: string) => {
  const player = await register(browser, `${base}${test.info().project.name.slice(0, 1)}`, name);
  open.push(player);
  return player;
};

async function signIn(
  browser: Browser,
  username: string,
  password = PASSWORD,
  options: BrowserContextOptions = {},
): Promise<Page> {
  const context = await browser.newContext(options);
  extra.push(context);
  const page = await context.newPage();
  await page.goto("/giris");
  await page.getByLabel("Kullanıcı adı").fill(username);
  await page.getByLabel("Şifre").fill(password);
  await page.getByRole("button", { name: "Giriş yap" }).click();
  await expect(page).toHaveURL(/\/lobi$/);
  return page;
}

const panel = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const connected = (page: Page) => expect(page.getByText("Bağlı", { exact: true })).toBeVisible();

async function scan(page: Page, label: string) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(
    result.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`),
    label,
  ).toEqual([]);
}

async function shot(page: Page, name: string, fullPage = true) {
  const dir = process.env.PRIVACY_SCREENSHOTS;
  if (dir && test.info().project.name === "chromium") await page.screenshot({ path: `${dir}/${name}.png`, fullPage });
}

test("data requests page is public and linked from the footer", async ({ page }) => {
  await page.goto("/giris");
  await page.getByRole("contentinfo").getByRole("link", { name: "Veri talepleri" }).click();
  await expect(page).toHaveURL(/\/veri-talepleri$/);
  await expect(page.getByRole("link", { name: "privacy@magdurlar.dev" })).toHaveAttribute(
    "href",
    "mailto:privacy@magdurlar.dev",
  );
  await scan(page, "data requests");
});

test("username, password and sessions across two devices and two tabs", async ({ browser }) => {
  const me = await reg(browser, "pv_s", "Seda");
  const other = await signIn(browser, me.username);
  await me.page.goto("/profil");
  const tab = await me.context.newPage();
  await tab.goto("/profil");

  const rename = panel(me.page, "Kullanıcı adını değiştir");
  const newName = `${me.username}x`;
  await rename.getByLabel("Yeni kullanıcı adı").fill(newName);
  await rename.getByLabel("Şifren").fill("yanlis-sifre-123");
  await rename.getByRole("button", { name: "Kullanıcı adını değiştir" }).click();
  await expect(rename.getByRole("alert")).toContainText("Şifre hatalı");
  await rename.getByLabel("Şifren").fill(PASSWORD);
  await rename.getByRole("button", { name: "Kullanıcı adını değiştir" }).click();
  await expect(me.page.getByText(`@${newName}`)).toBeVisible();

  const sessions = panel(me.page, "Açık oturumlar");
  await me.page.reload();
  await expect(sessions.getByRole("listitem")).toHaveCount(2);
  await expect(sessions.getByText("Bu cihaz", { exact: true })).toHaveCount(1);
  await shot(me.page, "account-desktop");
  await sessions.getByRole("button", { name: /oturumunu kapat$/ }).click();
  await expect(sessions.getByRole("listitem")).toHaveCount(1);
  await expect(other).toHaveURL(/\/giris\?neden=cikis$/);

  // A new device, then a password change: this browser (both tabs) stays, the other one is signed out.
  const third = await signIn(browser, newName);
  const next = "yeni-uzun-sifre-456";
  const password = panel(me.page, "Şifre değiştir");
  await password.getByLabel("Mevcut şifre").fill(PASSWORD);
  await password.getByLabel("Yeni şifre").fill(next);
  await password.getByRole("button", { name: "Şifreyi değiştir" }).click();
  await expect(password.getByText("Şifreniz değiştirildi.")).toBeVisible();
  await expect(third).toHaveURL(/\/giris/);
  await me.page.waitForTimeout(1_000);
  for (const page of [me.page, tab]) {
    await expect(page).toHaveURL(/\/profil$/);
    await connected(page);
  }

  // Signing out this device ends the other tab too.
  await panel(me.page, "Açık oturumlar").getByRole("button", { name: "Bu cihazdan çıkış yap" }).click();
  await expect(me.page).toHaveURL(/\/$/);
  await expect(tab).toHaveURL(/\/giris/);
});

test("export downloads only your own data", async ({ browser }) => {
  const a = await reg(browser, "pv_a", "Aylin Dışa");
  const b = await reg(browser, "pv_b", "Burak Gizli");
  await createRoomAndStart([a, b], "pisti");
  await a.page.goto("/profil");
  const exportPanel = panel(a.page, "Verilerini indir");
  await exportPanel.getByLabel("Şifren").fill(PASSWORD);
  const download = a.page.waitForEvent("download");
  await exportPanel.getByRole("button", { name: "Verilerimi indir" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("magdurlar-verilerim.json");
  const text = await readFile(await file.path(), "utf8");
  const data = JSON.parse(text) as { profile: { username: string }; games: unknown[] };
  expect(data.profile.username).toBe(a.username);
  expect(data.games).toHaveLength(1);
  for (const secret of [b.username, b.displayName, b.userId, PASSWORD]) expect(text).not.toContain(secret);
  await expect(exportPanel.getByText("Dosya indirildi.")).toBeVisible();
});

test("deleting during a game: explained first, then gone from the other player's screen", async ({ browser }) => {
  const leaver = await reg(browser, "pv_d", "Deniz Silinen");
  const stays = await reg(browser, "pv_k", "Kerem Kalan");
  const code = await createRoomAndStart([leaver, stays], "satranc", { roomName: "Deniz'in masası" });
  await expect(stays.page.locator("body")).toContainText(leaver.displayName);
  const secondTab = await leaver.context.newPage();
  await secondTab.goto("/lobi");

  await leaver.page.goto("/profil");
  const trigger = leaver.page.getByRole("button", { name: "Hesabımı sil" });
  // Keyboard: open, escape, focus comes back.
  await trigger.focus();
  await leaver.page.keyboard.press("Enter");
  const dialog = leaver.page.getByRole("dialog", { name: "Hesabı kalıcı olarak sil" });
  await expect(dialog).toBeVisible();
  await leaver.page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await leaver.page.keyboard.press("Enter");

  await expect(dialog).toContainText("devam eden oyundasın");
  await expect(dialog).toContainText("geri alınamaz");
  await scan(leaver.page, "delete dialog");
  await shot(leaver.page, "delete-dialog-desktop", false);
  const submit = dialog.getByRole("button", { name: "Hesabı kalıcı olarak sil" });
  await dialog.getByLabel(/kullanıcı adını yaz/).fill(leaver.username);
  await dialog.getByLabel("Şifren").fill("yanlis-sifre-123");
  await submit.click();
  await expect(dialog.getByRole("alert")).toContainText("Şifre hatalı");
  await dialog.getByLabel("Şifren").fill(PASSWORD);
  await submit.click();

  await expect(leaver.page).toHaveURL(/\/giris\?neden=silindi$/);
  await expect(leaver.page.getByText("Hesabın silindi.")).toBeVisible();
  await expect(secondTab).toHaveURL(/\/giris/);

  const body = stays.page.locator("body");
  await expect(body).not.toContainText(leaver.displayName, { timeout: 15_000 });
  await expect(body).not.toContainText(leaver.username);
  await expect(body).not.toContainText("Deniz'in masası");
  await stays.page.reload();
  await expect(stays.page).toHaveURL(new RegExp(`/oda/${code}$`));
  await connected(stays.page);
  await expect(body).not.toContainText(leaver.displayName);

  await leaver.page.getByLabel("Kullanıcı adı").fill(leaver.username);
  await leaver.page.getByLabel("Şifre").fill(PASSWORD);
  await leaver.page.getByRole("button", { name: "Giriş yap" }).click();
  await expect(leaver.page.getByRole("alert")).toContainText("hatalı");
});

test("phone layout: no sideways scrolling, usable targets, accessible", async ({ browser }) => {
  const me = await reg(browser, "pv_m", "Melis Çok Uzun Görünen Ad Soyad");
  const phone = await signIn(browser, me.username, PASSWORD, { viewport: { width: 360, height: 740 } });
  await phone.goto("/profil");
  await expect(panel(phone, "Açık oturumlar").getByRole("listitem")).toHaveCount(2);
  expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  for (const name of ["Hesabımı sil", "Verilerimi indir", "Diğer cihazlardan çıkış yap"]) {
    const box = await phone.getByRole("button", { name }).boundingBox();
    expect(box?.height, name).toBeGreaterThanOrEqual(44);
  }
  await scan(phone, "account on a phone");
  await shot(phone, "account-mobile");
  await phone.getByRole("button", { name: "Hesabımı sil" }).click();
  await expect(phone.getByRole("dialog")).toContainText("geri alınamaz");
  await expect(phone.getByRole("dialog").getByRole("button", { name: "Hesabı kalıcı olarak sil" })).toBeEnabled();
  expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await shot(phone, "delete-dialog-mobile", false);
});
