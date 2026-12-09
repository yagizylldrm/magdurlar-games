import { describe, expect, test } from "bun:test";
import { AccountExportSchema } from "@magdurlar/shared";
import { CUTOFFS, EXECUTABLE_POLICIES, monthsBefore } from "../src/retention/policies.ts";

const iso = (d: Date) => d.toISOString();

describe("retention periods", () => {
  test("month arithmetic is UTC and clamps to the end of the month", () => {
    expect(iso(monthsBefore(new Date("2027-03-31T10:00:00Z"), 1))).toBe("2027-02-28T10:00:00.000Z");
    expect(iso(monthsBefore(new Date("2028-02-29T00:00:00Z"), 12))).toBe("2027-02-28T00:00:00.000Z");
    expect(iso(monthsBefore(new Date("2027-01-15T23:59:59Z"), 24))).toBe("2025-01-15T23:59:59.000Z");
  });

  test("cutoffs match the documented periods", () => {
    const now = new Date("2027-06-15T12:00:00Z");
    expect(iso(CUTOFFS.expired_sessions(now))).toBe("2027-06-15T11:00:00.000Z");
    expect(iso(CUTOFFS.closed_rooms(now))).toBe("2027-06-14T12:00:00.000Z");
    expect(iso(CUTOFFS.game_events(now))).toBe("2027-06-08T12:00:00.000Z");
    expect(iso(CUTOFFS.game_history(now))).toBe("2026-06-15T12:00:00.000Z");
    expect(iso(CUTOFFS.inactive_accounts(now))).toBe("2025-06-15T12:00:00.000Z");
  });

  test("inactive accounts cannot be selected for removal", () => {
    expect(EXECUTABLE_POLICIES as readonly string[]).not.toContain("inactive_accounts");
  });
});

describe("account export allowlist", () => {
  const at = "2027-01-01T00:00:00.000Z";
  const valid = {
    version: 1,
    exportedAt: at,
    complete: true,
    contact: "privacy@magdurlar.dev",
    profile: {
      id: "a",
      username: "a",
      displayName: "A",
      createdAt: at,
      updatedAt: at,
      lastActiveAt: at,
      passwordChangedAt: at,
    },
    legalAcceptances: [
      {
        termsVersion: "2026-12-09",
        adultDeclared: true,
        privacyNoticeVersion: "2026-12-09",
        kvkkNoticeVersion: "2026-12-09",
        locale: "tr",
        context: "registration",
        acceptedAt: at,
      },
    ],
    currentSeat: { roomName: "n", gameId: "pisti", seat: 0, joinedAt: at },
    sessions: [{ createdAt: at, updatedAt: at, expiresAt: at, ipAddress: null, userAgent: null, current: true }],
    ownedRooms: [{ name: "n", gameId: "pisti", visibility: "PRIVATE", createdAt: at, closedAt: null }],
    games: [
      {
        gameId: "pisti",
        status: "COMPLETED",
        startedAt: at,
        endedAt: at,
        seat: 0,
        outcome: { won: true, score: 10, reason: "score" },
      },
    ],
  };

  test("accepts the listed fields", () => {
    expect(AccountExportSchema.safeParse(valid).success).toBe(true);
  });

  test.each([
    ["profile", { ...valid, profile: { ...valid.profile, email: "x@y.z" } }],
    ["session token", { ...valid, sessions: [{ ...valid.sessions[0], token: "t" }] }],
    ["raw state", { ...valid, games: [{ ...valid.games[0], state: {} }] }],
    ["players", { ...valid, games: [{ ...valid.games[0], players: [] }] }],
    ["events", { ...valid, events: [] }],
    ["all scores", { ...valid, games: [{ ...valid.games[0], outcome: { ...valid.games[0]?.outcome, scores: {} } }] }],
  ])("rejects an unlisted field: %s", (_name, value) => {
    expect(AccountExportSchema.safeParse(value).success).toBe(false);
  });
});
