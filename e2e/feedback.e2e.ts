import { expect, type Page, test } from "@playwright/test";
import { createRoomAndStart, type Player, register } from "./helpers.ts";

/**
 * Motion and audio follow confirmed state only: nothing plays for the first snapshot or a reload, effects
 * appear after a real move, and the in-app preferences switch them off. Audio is observed through a stub
 * AudioContext that counts the nodes the synth creates.
 */

test.describe.configure({ mode: "serial" });

const AUDIO_STUB = `
  window.__sounds = 0;
  class Param { setValueAtTime() {} exponentialRampToValueAtTime() {} }
  class Ctx {
    state = "running"; currentTime = 0; sampleRate = 8000; destination = {};
    resume() { return Promise.resolve(); } close() { return Promise.resolve(); }
    createGain() { return { gain: Object.assign(new Param(), { value: 0 }), connect() {} }; }
    createOscillator() { window.__sounds++; return { type: "", frequency: new Param(), connect() {}, start() {}, stop() {} }; }
    createBufferSource() { window.__sounds++; return { buffer: null, connect() {}, start() {}, stop() {} }; }
    createBiquadFilter() { return { type: "", frequency: { value: 0 }, Q: { value: 0 }, connect() {} }; }
    createBuffer(c, n) { return { getChannelData: () => new Float32Array(n) }; }
  }
  window.AudioContext = Ctx;
`;

const sounds = (page: Page) => page.evaluate(() => (window as unknown as { __sounds: number }).__sounds);
const fxCount = (page: Page) => page.locator('[class*="fx-"]').count();

const players: Player[] = [];
async function closeAll(): Promise<void> {
  // Finished tests must not leave browsers (and their sockets) running behind the next one.
  for (const p of players.splice(0)) await p.context.close();
}
test.afterAll(closeAll);

async function actor(): Promise<{ me: Player; other: Player }> {
  for (const p of players) {
    if ((await p.page.getByTestId("turn-indicator").textContent())?.includes("Sıra sende")) {
      return { me: p, other: players.find((o) => o !== p) as Player };
    }
  }
  throw new Error("nobody is to act");
}

test("preferences persist, and the motion preference disables effects", async ({ browser }) => {
  const p = await register(browser, "fx_prefs", "Ayşe");
  players.push(p);
  await p.page.goto("/profil");
  const panel = p.page.getByTestId("gameplay-prefs");
  await expect(panel).toBeVisible();
  await panel.getByLabel("Ses efektleri").uncheck();
  await panel.getByLabel("Hareket").selectOption("off");
  await p.page.reload();
  await expect(p.page.getByTestId("gameplay-prefs").getByLabel("Ses efektleri")).not.toBeChecked();
  await expect(p.page.getByTestId("gameplay-prefs").getByLabel("Hareket")).toHaveValue("off");
  await expect(p.page.locator("html")).toHaveAttribute("data-motion", "off");
  // Back to defaults for the game test.
  await p.page.getByTestId("gameplay-prefs").getByLabel("Ses efektleri").check();
  await p.page.getByTestId("gameplay-prefs").getByLabel("Hareket").selectOption("on");
  await expect(p.page.locator("html")).toHaveAttribute("data-motion", "on");
});

test("no effects or sounds for the first snapshot or a reload; a real move plays both", async ({ browser }) => {
  await closeAll();
  for (const [base, name] of [
    ["fx_a", "Ayşe"],
    ["fx_b", "Burak"],
  ] as const) {
    const p = await register(browser, base, name);
    await p.page.addInitScript(AUDIO_STUB);
    players.push(p);
  }
  await createRoomAndStart(players, "pisti");
  for (const p of players) {
    await p.page.reload();
    await expect(p.page.getByTestId("pisti-board")).toBeVisible();
    // A gesture unlocks audio; the snapshot itself must stay silent.
    await p.page.locator("body").click({ position: { x: 5, y: 5 } });
    await p.page.waitForTimeout(1100);
    expect(await sounds(p.page)).toBe(0);
    expect(await fxCount(p.page)).toBe(0);
  }

  const { me, other } = await actor();
  await me.page.getByTestId("hand-card").first().click();
  for (const p of [me, other]) {
    // A play pops the pile; a capture clears it and rings the pile instead: either way an effect shows.
    await expect.poll(() => fxCount(p.page)).toBeGreaterThan(0);
    await expect.poll(() => sounds(p.page)).toBeGreaterThan(0);
  }
  // The effect is transient: it clears by itself and never replays.
  await expect.poll(() => fxCount(other.page), { timeout: 5000 }).toBe(0);
  const heard = await sounds(other.page);
  await other.page.waitForTimeout(1200);
  expect(await sounds(other.page)).toBe(heard);

  // Reloading mid-game is a fresh snapshot again: still silent and still.
  await other.page.reload();
  await expect(other.page.getByTestId("pisti-board")).toBeVisible();
  await other.page.waitForTimeout(1100);
  expect(await sounds(other.page)).toBe(0);
  expect(await fxCount(other.page)).toBe(0);
});

test("mute control silences the next move; motion off removes the effect class", async () => {
  const { me, other } = await actor();
  await other.page.getByTestId("sound-toggle").click();
  await expect(other.page.getByTestId("sound-toggle")).toHaveAttribute("aria-pressed", "true");
  await other.page.evaluate(() => {
    localStorage.setItem(
      "mg.prefs.v1",
      JSON.stringify({ soundEnabled: false, volume: 0.6, turnSound: true, motion: "off", vibration: false }),
    );
  });
  await other.page.reload();
  await expect(other.page.getByTestId("pisti-board")).toBeVisible();
  await me.page.getByTestId("hand-card").first().click();
  // The move is confirmed once the turn passes to the muted browser.
  await expect(other.page.getByTestId("turn-indicator")).toContainText("Sıra sende");
  await other.page.waitForTimeout(600);
  expect(await sounds(other.page)).toBe(0);
  expect(await fxCount(other.page)).toBe(0);
});

test("prefers-reduced-motion removes effects but sounds and state still work", async ({ browser }) => {
  await closeAll();
  for (const [base, name] of [
    ["fx_rm_a", "Ayşe"],
    ["fx_rm_b", "Burak"],
  ] as const) {
    const p = await register(browser, base, name);
    await p.page.addInitScript(AUDIO_STUB);
    await p.page.emulateMedia({ reducedMotion: "reduce" });
    players.push(p);
  }
  await createRoomAndStart(players, "pisti");
  const { me, other } = await actor();
  await other.page.locator("body").click({ position: { x: 5, y: 5 } });
  await me.page.getByTestId("hand-card").first().click();
  await expect(other.page.getByTestId("turn-indicator")).toContainText("Sıra sende");
  await expect.poll(() => sounds(other.page)).toBeGreaterThan(0);
  expect(await fxCount(other.page)).toBe(0);
  expect(await fxCount(me.page)).toBe(0);
});

test("returning to a table after missing a move: state converges, nothing replays, live play resumes with effects", async ({
  browser,
}) => {
  await closeAll();
  for (const [base, name] of [
    ["fx_rc_a", "Ayşe"],
    ["fx_rc_b", "Burak"],
  ] as const) {
    const p = await register(browser, base, name);
    await p.page.addInitScript(AUDIO_STUB);
    players.push(p);
  }
  await createRoomAndStart(players, "satranc");
  const { me, other } = await actor();
  const room = other.page.url();
  await me.page.locator("body").click({ position: { x: 5, y: 5 } });
  // The second player leaves the table view, misses a move, then comes back (same path as a long reconnect:
  // a fresh snapshot that is newer than anything it saw).
  await other.page.goto("/lobi");
  await me.page.locator("[data-testid=square]:not([data-piece=''], [disabled])").first().click();
  await me.page.locator("[data-testid=square][data-legal=true]").first().click();
  await expect(me.page.getByTestId("turn-indicator")).not.toContainText("Sıra sende");
  await other.page.goto(room);
  await expect(other.page.getByTestId("turn-indicator")).toContainText("Sıra sende", { timeout: 30_000 });
  await other.page.locator("body").click({ position: { x: 5, y: 5 } });
  await other.page.waitForTimeout(1200);
  expect(await sounds(other.page)).toBe(0);
  expect(await fxCount(other.page)).toBe(0);
  // Live play resumes: the next move is a clean +1 and is heard by the browser that stayed.
  const before = await sounds(me.page);
  const piece = other.page.locator("[data-testid=square]:not([data-piece=''], [disabled])").first();
  // A late projection legitimately clears a half-made selection (stale-selection guard), so select-and-move retries as a unit.
  await expect(async () => {
    if ((await piece.getAttribute("aria-pressed")) !== "true") await piece.click({ timeout: 3000 });
    await expect(piece).toHaveAttribute("aria-pressed", "true", { timeout: 1500 });
    await other.page.locator("[data-testid=square][data-legal=true]").first().click({ timeout: 3000 });
  }).toPass({ timeout: 30_000 });
  await expect(me.page.getByTestId("turn-indicator")).toContainText("Sıra sende");
  await expect.poll(() => sounds(me.page)).toBeGreaterThan(before);
});
