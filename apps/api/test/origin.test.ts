import { describe, expect, test } from "bun:test";
import { isAllowedSocketOrigin } from "../src/realtime/origin.ts";

const ORIGIN = "https://games.example.test";

describe("isAllowedSocketOrigin", () => {
  test("accepts the exact public origin", () => {
    expect(isAllowedSocketOrigin({ origin: ORIGIN }, ORIGIN)).toBe(true);
  });

  test.each(["https://evil.example", "http://games.example.test", "https://games.example.test:8443", "null", ""])(
    "rejects origin %p",
    (origin) => {
      expect(isAllowedSocketOrigin({ origin }, ORIGIN)).toBe(false);
    },
  );

  test("accepts originless same-origin polling (Fetch Metadata)", () => {
    expect(isAllowedSocketOrigin({ "sec-fetch-site": "same-origin" }, ORIGIN)).toBe(true);
  });

  test.each(["cross-site", "same-site", "none", undefined])(
    "rejects originless request with sec-fetch-site %p",
    (site) => {
      const headers = site === undefined ? {} : { "sec-fetch-site": site };
      expect(isAllowedSocketOrigin(headers, ORIGIN)).toBe(false);
    },
  );
});
