import { describe, expect, test } from "bun:test";
import { formatCountdown, offlineWaits, secondsLeft } from "../src/lib/countdown.ts";

const member = (userId: string, reconnectDeadline?: number | null) => ({
  userId,
  username: userId,
  displayName: userId.toUpperCase(),
  seat: 0,
  ready: false,
  online: reconnectDeadline === null,
  ...(reconnectDeadline === undefined ? {} : { reconnectDeadline }),
});

describe("reconnect countdown", () => {
  test("counts to the server deadline whatever the browser clock says", () => {
    for (const skew of [-60_000, 0, 60_000]) {
      const browserNow = 1_000_000 + skew;
      const offset = 1_000_000 - browserNow;
      expect(secondsLeft(1_300_000, offset, browserNow)).toBe(300);
      expect(secondsLeft(1_300_000, offset, browserNow + 299_500)).toBe(1);
      expect(secondsLeft(1_300_000, offset, browserNow + 400_000)).toBe(0);
    }
    expect(formatCountdown(300)).toBe("5:00");
    expect(formatCountdown(9)).toBe("0:09");
  });

  test("only offline members with a server deadline are listed", () => {
    expect(offlineWaits([member("a", null), member("b", 5), member("c")])).toEqual([
      { userId: "b", name: "B", deadline: 5 },
    ]);
  });
});
