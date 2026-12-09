import { type Browser, type BrowserContext, expect, type Page } from "@playwright/test";

/**
 * Shared Playwright helpers: registration, realtime traffic capture (WebSocket frames and long-polling
 * bodies), room setup through the UI, and parsing of the game projections a browser actually received.
 */

export const PASSWORD = "correct-horse-battery";
const suffix = Date.now().toString(36).slice(-6);

export interface Capture {
  traffic: string[];
  /** Pending reads of long-polling response bodies; awaited before asserting. */
  reads: Promise<void>[];
  failures: string[];
}

export interface Player {
  context: BrowserContext;
  page: Page;
  username: string;
  displayName: string;
  /** Server user id (from /api/me), used to check that projections were addressed to this player. */
  userId: string;
  /** Every Socket.IO payload this browser received, over WebSocket frames or HTTP long-polling. */
  capture: Capture;
}

/** Record all realtime traffic of a page from the start, whichever transport carries it. */
export function captureRealtime(page: Page): Capture {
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

/** All captured traffic, after every completed polling response has been read. */
export async function trafficOf(player: Player): Promise<string[]> {
  await Promise.all(player.capture.reads);
  expect(player.capture.failures).toEqual([]);
  return player.capture.traffic;
}

export async function register(browser: Browser, base: string, displayName: string): Promise<Player> {
  const context = await browser.newContext();
  const page = await context.newPage();
  const capture = captureRealtime(page);
  const username = `${base}_${suffix}`;
  // The API enforces a per-IP request budget (300/min); a long suite from one machine can brush against it, so
  // a refused sign-up or session lookup is retried after the window has moved on instead of failing the test.
  for (let attempt = 0; ; attempt++) {
    await page.goto("/kayit");
    await page.getByLabel("Kullanıcı adı").fill(username);
    await page.getByLabel("Görünen ad").fill(displayName);
    await page.getByLabel("Şifre").fill(PASSWORD);
    // Two separate, unticked declarations: Terms acceptance and the adult self-declaration.
    await page.getByRole("checkbox", { name: /Kullanım Koşulları/ }).check();
    await page.getByRole("checkbox", { name: /18 yaşında/ }).check();
    await page.getByRole("button", { name: "Hesap oluştur" }).click();
    try {
      await expect(page).toHaveURL(/\/lobi$/, { timeout: 20_000 });
      break;
    } catch (error) {
      if (attempt >= 3) throw error;
      // A slow browser may have signed up already: only retry the sign-up when there is no session yet.
      if ((await page.request.get("/api/me")).ok()) {
        await page.goto("/lobi");
        break;
      }
      await page.waitForTimeout(15_000);
    }
  }
  let me = await page.request.get("/api/me");
  for (let attempt = 0; me.status() === 429 && attempt < 4; attempt++) {
    await page.waitForTimeout(10_000);
    me = await page.request.get("/api/me");
  }
  expect(me.ok()).toBe(true);
  const userId = ((await me.json()) as { user: { id: string } }).user.id;
  return { context, page, username, displayName, userId, capture };
}

export function seat(page: Page, username: string) {
  return page.locator(`[data-testid="seat"][data-user="${username}"]`);
}

/**
 * Creates a private room for `gameId` as `players[0]`, seats the others by code, readies everyone and
 * starts the game. `configure` may set game options on the owner's create form before submitting.
 * Returns the room code once every browser shows the game table.
 */
export async function createRoomAndStart(
  players: Player[],
  gameId: string,
  options: { roomName?: string; configure?: (page: Page) => Promise<void> } = {},
): Promise<string> {
  const [owner, ...guests] = players;
  if (!owner) throw new Error("no players");
  await owner.page.goto("/lobi");
  await owner.page.getByRole("button", { name: "Masa kur", exact: true }).click();
  await owner.page.getByLabel("Oyun").selectOption(gameId);
  await owner.page.getByLabel("Masa adı").fill(options.roomName ?? `${gameId} masası`);
  await owner.page.getByLabel("Özel").check();
  const capacity = owner.page.getByLabel("Oyuncu sayısı");
  if (await capacity.isVisible()) await capacity.selectOption(String(players.length));
  await options.configure?.(owner.page);
  await owner.page.getByRole("button", { name: "Masayı kur" }).click();
  await expect(owner.page).toHaveURL(/\/oda\/[A-Z0-9]{6}$/);
  const code = (await owner.page.getByTestId("room-code").textContent())?.trim() ?? "";
  for (const guest of guests) {
    await guest.page.goto("/lobi");
    await guest.page.getByRole("button", { name: "Kodla katıl" }).click();
    await guest.page.getByLabel("Oda kodu").fill(code);
    await guest.page.getByRole("button", { name: "Masaya otur" }).click();
    await expect(guest.page).toHaveURL(new RegExp(`/oda/${code}$`));
  }
  for (const player of players) {
    await player.page.getByRole("button", { name: "Hazırım" }).click();
    for (const other of players) await expect(seat(other.page, player.username)).toHaveAttribute("data-ready", "true");
  }
  const start = owner.page.getByRole("button", { name: "Oyunu başlat" });
  await expect(start).toBeEnabled();
  await start.click();
  for (const player of players) await expect(player.page.locator("#oyun-masasi")).toBeVisible();
  return code;
}

/** A game projection as delivered to a browser: a `game:state` push or a `game:sync` ack. */
export interface ReceivedGameMessage {
  source: "push" | "sync";
  message: {
    gameSessionId: string;
    gameId: string;
    version: number;
    status: string;
    seat: number | null;
    players: { seat: number; userId: string }[];
    view: unknown;
    outcome: unknown;
  };
}

function isGameMessage(value: unknown): value is ReceivedGameMessage["message"] {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.gameSessionId === "string" && typeof v.version === "number" && Array.isArray(v.players) && "view" in v
  );
}

/** Parses Engine.IO/Socket.IO text packets (`42[...]` events, `43<id>[...]` acks) out of captured traffic. */
export async function gameMessages(player: Player): Promise<ReceivedGameMessage[]> {
  const out: ReceivedGameMessage[] = [];
  for (const payload of await trafficOf(player)) {
    for (const packet of payload.split("\x1e")) {
      const match = /^4([23])\d*(\[.*\])$/s.exec(packet);
      if (!match) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(match[2] ?? "");
      } catch {
        continue;
      }
      if (!Array.isArray(parsed)) continue;
      if (match[1] === "2" && parsed[0] === "game:state" && isGameMessage(parsed[1])) {
        out.push({ source: "push", message: parsed[1] });
      } else if (match[1] === "3") {
        const ack = parsed[0] as { ok?: boolean; data?: unknown } | undefined;
        if (ack?.ok && isGameMessage(ack.data)) out.push({ source: "sync", message: ack.data });
      }
    }
  }
  return out;
}

/**
 * Asserts that every projection this browser received for `gameSessionId` was addressed to this player:
 * one fixed seat that the message maps to this player's user id, with pushes in strictly increasing
 * version order. Returns the seat and the messages ordered by version (pushes and syncs), so a test can
 * compare a specific version's private data with what the page showed at that version.
 */
export async function ownGameMessages(
  player: Player,
  gameSessionId?: string,
): Promise<{ seat: number; messages: ReceivedGameMessage["message"][] }> {
  const received = await gameMessages(player);
  const session = gameSessionId ?? received.at(-1)?.message.gameSessionId;
  const relevant = received.filter((r) => r.message.gameSessionId === session);
  expect(relevant.length, `${player.username} received no projections`).toBeGreaterThan(0);
  const seatNo = relevant[0]?.message.seat ?? null;
  expect(seatNo, `${player.username} received a spectator projection`).not.toBeNull();
  let previousPush = -1;
  for (const { source, message } of relevant) {
    expect(message.seat, `${player.username} v${message.version}: wrong seat`).toBe(seatNo);
    const owner = message.players.find((p) => p.seat === message.seat)?.userId;
    expect(owner, `${player.username} v${message.version}: seat not mapped to this user`).toBe(player.userId);
    if (source === "push") {
      expect(message.version, `${player.username}: push versions must increase`).toBeGreaterThan(previousPush);
      previousPush = message.version;
    }
  }
  const byVersion = new Map(relevant.map((r) => [r.message.version, r.message]));
  return {
    seat: seatNo as number,
    messages: [...byVersion.values()].sort((a, b) => a.version - b.version),
  };
}
