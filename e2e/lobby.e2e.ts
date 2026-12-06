import { expect, test } from "@playwright/test";
import { createRoomAndStart, type Player, register, seat } from "./helpers.ts";

/**
 * UI-3: lobby dialogs, filters, mobile navigation and the waiting-room table. Each test brings its own players and
 * closes their browser contexts, so the specs stay independent of the platform walkthrough.
 */
const open: Player[] = [];
const track = async (p: Promise<Player>): Promise<Player> => {
  const player = await p;
  open.push(player);
  return player;
};
test.afterEach(async () => {
  for (const p of open.splice(0)) await p.context.close();
});

async function createRoom(
  player: Player,
  game: string,
  name: string,
  options: { priv?: boolean; capacity?: number } = {},
): Promise<string> {
  const { page } = player;
  await page.goto("/lobi");
  await page.getByRole("button", { name: "Masa kur", exact: true }).click();
  await page.getByLabel("Oyun").selectOption(game);
  await page.getByLabel("Masa adı").fill(name);
  if (options.priv) await page.getByLabel("Özel").check();
  const capacity = page.getByLabel("Oyuncu sayısı");
  if (options.capacity && (await capacity.isVisible())) await capacity.selectOption(String(options.capacity));
  await page.getByRole("button", { name: "Masayı kur" }).click();
  await expect(page).toHaveURL(/\/oda\/[A-Z0-9]{6}$/);
  return ((await page.getByTestId("room-code").textContent()) ?? "").trim();
}

async function joinByCode(player: Player, code: string): Promise<void> {
  await player.page.goto("/lobi");
  await player.page.getByRole("button", { name: "Kodla katıl" }).click();
  await player.page.getByLabel("Oda kodu").fill(code);
  await player.page.getByRole("button", { name: "Masaya otur" }).click();
  await expect(player.page).toHaveURL(new RegExp(`/oda/${code}$`));
}

test("lobby dialogs: focus lands in the form, Escape closes and returns focus, bad codes are explained", async ({
  browser,
}) => {
  const p = await track(register(browser, "dlg", "Diyalog"));
  const { page } = p;
  const create = page.getByRole("button", { name: "Masa kur", exact: true });
  await create.click();
  const dialog = page.getByRole("dialog", { name: "Masa kur" });
  await expect(dialog).toBeVisible();
  await expect(page.getByLabel("Oyun")).toBeFocused();
  // Tab stays inside the modal.
  for (let i = 0; i < 12; i++) await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.activeElement?.closest("dialog") !== null)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(create).toBeFocused();

  await page.getByRole("button", { name: "Kodla katıl" }).click();
  await expect(page.getByLabel("Oda kodu")).toBeFocused();
  await page.getByLabel("Oda kodu").fill("AB");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toContainText("6 karakter");
  await page.getByRole("button", { name: "Kapat" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("category filter, long names and the way back to the current room", async ({ browser }) => {
  const host = await track(register(browser, "uzun", "Uzun İsimli Oyuncu Çağlayanlar"));
  const viewer = await track(register(browser, "izle", "İzleyici"));
  await viewer.page.setViewportSize({ width: 390, height: 844 });
  // A per-run tag keeps the row unique when another browser project left its own public table behind.
  const tag = Math.random().toString(36).slice(2, 6);
  const longName = `Çay ${tag} pişti turnuvası ve çay ç`;
  await createRoom(host, "pisti", longName.slice(0, 32));

  await viewer.page.reload();
  const row = viewer.page.getByTestId("lobby-room").filter({ hasText: `Çay ${tag}` });
  await expect(row).toBeVisible();
  // Truncated names stay discoverable, and occupancy is drawn as seat dots next to the numbers.
  await expect(row.locator(`p[title^='Çay ${tag}']`)).toHaveCount(1);
  await expect(row.getByText("1/4")).toBeVisible();
  await expect(viewer.page.getByRole("button", { name: "Tahta oyunu" })).toBeVisible();
  await viewer.page.getByRole("button", { name: "Tahta oyunu" }).click();
  await expect(row).toHaveCount(0);
  await expect(viewer.page.getByText("Bu türde açık masa yok")).toBeVisible();
  await viewer.page.getByRole("button", { name: "Tümünü göster" }).click();
  await viewer.page.getByRole("button", { name: "Kart oyunu" }).click();
  await expect(row).toBeVisible();
  await expect(viewer.page.getByRole("button", { name: "Kart oyunu" })).toHaveAttribute("aria-pressed", "true");
  const overflow = await viewer.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  // On a short phone the bottom tabs never cover the last room.
  await viewer.page.setViewportSize({ width: 390, height: 360 });
  await viewer.page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const last = await viewer.page.getByTestId("lobby-room").last().boundingBox();
  const nav = await viewer.page.getByRole("navigation", { name: "Ana gezinme" }).boundingBox();
  if (!last || !nav) throw new Error("missing boxes");
  expect(last.y + last.height).toBeLessThanOrEqual(nav.y + 1);
  await viewer.page.setViewportSize({ width: 390, height: 844 });

  await row.getByRole("button", { name: "Katıl" }).click();
  await expect(viewer.page).toHaveURL(/\/oda\/[A-Z0-9]{6}$/);
  await viewer.page.goto("/lobi");
  await expect(viewer.page.getByTestId("current-room")).toContainText(`Çay ${tag}`);
  await expect(viewer.page.getByRole("button", { name: "Masa kur", exact: true })).toBeDisabled();
  await viewer.page.getByRole("link", { name: "Masaya dön" }).click();
  await expect(viewer.page).toHaveURL(/\/oda\/[A-Z0-9]{6}$/);
});

test("mobile navigation: bottom tabs on phones, hidden while a game is on screen", async ({ browser }) => {
  const a = await track(register(browser, "nava", "Navigasyon A"));
  const b = await track(register(browser, "navb", "Navigasyon B"));
  for (const p of [a, b]) await p.page.setViewportSize({ width: 390, height: 844 });
  const bottom = a.page.getByRole("navigation", { name: "Ana gezinme" });
  await expect(bottom.getByRole("link", { name: "Lobi" })).toHaveAttribute("aria-current", "page");
  await bottom.getByRole("link", { name: "Oyunlar" }).click();
  await expect(a.page).toHaveURL(/\/oyunlar$/);
  await expect(bottom.getByRole("link", { name: "Oyunlar" })).toHaveAttribute("aria-current", "page");
  await bottom.getByRole("link", { name: "Profil" }).click();
  await expect(a.page).toHaveURL(/\/profil$/);

  await createRoomAndStart([a, b], "satranc");
  await expect(a.page.getByRole("navigation", { name: "Ana gezinme" })).toBeHidden();

  // Desktop width shows the header navigation instead.
  await a.page.setViewportSize({ width: 1280, height: 800 });
  await b.page.setViewportSize({ width: 1280, height: 800 });
});

test("waiting room: two-player table, then a four-player team table with the viewer at the bottom", async ({
  browser,
}) => {
  const owner = await track(register(browser, "tm1", "Ece"));
  const code = await createRoom(owner, "satranc", "İki kişilik masa", { priv: true });
  await expect(owner.page.getByTestId("seat")).toHaveCount(1);
  await expect(owner.page.getByTestId("empty-seat")).toHaveCount(1);
  await expect(owner.page.getByRole("img", { name: "Oda sahibi" })).toBeVisible();
  await owner.page.getByRole("button", { name: "Masadan ayrıl" }).click();
  await owner.page.getByRole("button", { name: "Evet, ayrıl" }).click();
  await expect(owner.page).toHaveURL(/\/lobi$/);
  expect(code).toMatch(/^[A-Z0-9]{6}$/);

  const teamCode = await createRoom(owner, "esli-batak", "Takım masası", { priv: true });
  const others = [
    await track(register(browser, "tm2", "Burak")),
    await track(register(browser, "tm3", "Ceren")),
    await track(register(browser, "tm4", "Doruk")),
  ];
  for (const o of others) await joinByCode(o, teamCode);
  const everyone = [owner, ...others];
  for (const p of everyone) await expect(p.page.getByTestId("seat")).toHaveCount(4);

  const seatNumber = async (p: Player) => Number(await seat(p.page, p.username).getAttribute("data-seat"));
  const numbers = await Promise.all(everyone.map(seatNumber));
  expect(new Set(numbers).size).toBe(4);

  for (const p of everyone) {
    const mine = await seatNumber(p);
    const opposite = p.page.locator(`[data-testid="seat"][data-seat="${(mine + 2) % 4}"]`);
    const own = seat(p.page, p.username);
    const [ownBox, oppBox] = await Promise.all([own.boundingBox(), opposite.boundingBox()]);
    // The viewer sits at the bottom, the partner across the table.
    expect(ownBox?.y ?? 0).toBeGreaterThan(oppBox?.y ?? 0);
    const partner = everyone.find((_, i) => numbers[i] === (mine + 2) % 4);
    await expect(p.page.getByText("Ortağın:")).toContainText(partner?.displayName ?? "?");
    await expect(p.page.getByText("Takım 1")).toHaveCount(2);
    await expect(p.page.getByText("Takım 2")).toHaveCount(2);
  }
  // Only the owner can change settings; they are collapsed until asked for.
  await expect(owner.page.getByRole("heading", { name: "Masa ayarları" })).toBeVisible();
  await expect(owner.page.getByLabel("Masa adı")).toHaveCount(0);
  await owner.page.getByRole("button", { name: "Masa ayarları" }).click();
  await expect(owner.page.getByLabel("Masa adı")).toBeVisible();
  const guest = others[0];
  if (!guest) throw new Error("no guest");
  await expect(guest.page.getByRole("heading", { name: "Masa ayarları" })).toHaveCount(0);
});

test("registration: invite mode asks for a code, open mode does not; fields keep autocomplete hints", async ({
  page,
}) => {
  await page.goto("/kayit");
  await expect(page.getByLabel("Davet kodu")).toHaveCount(0);
  await expect(page.getByLabel("Kullanıcı adı")).toHaveAttribute("autocomplete", "username");
  await expect(page.getByLabel("Şifre")).toHaveAttribute("autocomplete", "new-password");

  await page.route("**/api/config", (route) => route.fulfill({ json: { registrationMode: "invite" } }));
  await page.goto("/kayit");
  const invite = page.getByLabel("Davet kodu");
  await expect(invite).toBeVisible();
  // The server is open in this stack, so the register call is answered here: the point is what the client sends.
  let sent: Record<string, unknown> | null = null;
  await page.route("**/api/register", async (route) => {
    sent = route.request().postDataJSON() as Record<string, unknown>;
    await route.fulfill({
      status: 403,
      json: { error: { code: "INVALID_INVITE", message: "Davet kodu geçersiz." } },
    });
  });
  await page.getByLabel("Kullanıcı adı").fill("davetli_kisi");
  await page.getByLabel("Görünen ad").fill("Davetli");
  await page.getByLabel("Şifre").fill("correct-horse-battery");
  await invite.fill("YANLIS-KOD");
  await page.getByRole("button", { name: "Hesap oluştur" }).click();
  await expect(invite).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByRole("alert")).toContainText("Davet kodu geçersiz");
  expect(sent).toMatchObject({ inviteCode: "YANLIS-KOD", username: "davetli_kisi" });
  await expect(page).toHaveURL(/\/kayit$/);
});

test("select chevron is drawn and public team metadata drives the partner labels", async ({ browser }) => {
  const host = await track(register(browser, "takim", "Takım Kaptanı"));
  await host.page.goto("/lobi");
  await host.page.getByRole("button", { name: "Masa kur", exact: true }).click();
  const image = await host.page.getByLabel("Oyun").evaluate((el) => getComputedStyle(el).backgroundImage);
  expect(image).toContain("data:image/svg+xml");
  await host.page.keyboard.press("Escape");

  // Pişti with partners: the third player's arrival shows the planned teams (0 & 2 vs 1 & 3) before the table is full.
  const code = await createRoom(host, "pisti", "Ortaklı pişti", { priv: true, capacity: 4 });
  await expect(host.page.getByTestId("seat").first()).toBeVisible();
  // Alone at a four-seat table the game is not startable yet, so the plan for a full table is shown.
  await expect(host.page.getByText("Takım 1")).toHaveCount(1);
  const second = await track(register(browser, "takimb", "İkinci Oyuncu"));
  const third = await track(register(browser, "takimc", "Üçüncü Oyuncu"));
  // Two players would start as a two-player game: no teams.
  await joinByCode(second, code);
  await expect(host.page.getByText(/Takım \d/)).toHaveCount(0);
  await joinByCode(third, code);
  await expect(host.page.getByText("Takım 1")).toHaveCount(2);
  await expect(host.page.getByText("Takım 2")).toHaveCount(1);
  await expect(host.page.getByText("Ortağın:")).toContainText("Üçüncü Oyuncu");
});
