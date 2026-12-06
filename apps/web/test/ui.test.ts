import { describe, expect, test } from "bun:test";
import { initials } from "../src/lib/initials.ts";

describe("initials", () => {
  test("uses the first letters of two words, upper-cased the Turkish way", () => {
    expect(initials("ayşe yılmaz")).toBe("AY");
    expect(initials("ismail k.")).toBe("İK");
    expect(initials("ıspanak")).toBe("IS");
  });
  test("single words use two letters; empty input falls back", () => {
    expect(initials("Ömer")).toBe("ÖM");
    expect(initials("  ")).toBe("?");
    expect(initials("x")).toBe("X");
  });
  test("a long username-style name stays at two characters", () => {
    expect(initials("uzun_kullanici_adi_ornek").length).toBe(2);
  });
});
