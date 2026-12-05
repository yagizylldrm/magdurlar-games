import { describe, expect, test } from "bun:test";
import { DisplayNameSchema, LoginSchema, normalizeUsername, RegisterSchema, UsernameSchema } from "../src/index.ts";

describe("username", () => {
  test("normalizes ASCII case only", () => {
    expect(normalizeUsername("  Ali_Veli.42 ")).toBe("ali_veli.42");
  });

  test.each(["ali", "ali_veli", "a.b.c", "user123", "abc_"])("accepts %p", (name) => {
    expect(UsernameSchema.safeParse(name).success).toBe(true);
  });

  test.each([
    "ab",
    "a".repeat(21),
    "İsmail",
    "ısmail",
    "ali veli",
    "ali..veli",
    "ali.",
    ".ali",
    "_ali",
    "admin",
    "ali\u{200b}",
    "ali-veli",
  ])("rejects %p", (name) => {
    expect(UsernameSchema.safeParse(name).success).toBe(false);
  });
});

describe("display name", () => {
  test("accepts Turkish letters and normalizes whitespace", () => {
    expect(DisplayNameSchema.parse("  Çağrı   Öğüt ")).toBe("Çağrı Öğüt");
  });

  test.each(["", " ", "a".repeat(33), "ali\u{202E}veli", "ali\u{0}", "<script>", "ali\u{200d}veli"])(
    "rejects %p",
    (name) => {
      expect(DisplayNameSchema.safeParse(name).success).toBe(false);
    },
  );
});

describe("register/login payloads", () => {
  test("rejects unknown fields such as client-supplied ids or emails", () => {
    const result = RegisterSchema.safeParse({
      username: "ali",
      displayName: "Ali",
      password: "correct horse battery",
      email: "x@y.z",
    });
    expect(result.success).toBe(false);
  });

  test("enforces password length", () => {
    expect(RegisterSchema.safeParse({ username: "ali", displayName: "Ali", password: "short" }).success).toBe(false);
    expect(RegisterSchema.safeParse({ username: "ali", displayName: "Ali", password: "x".repeat(129) }).success).toBe(
      false,
    );
  });

  test("login normalizes username", () => {
    expect(LoginSchema.parse({ username: "ALI", password: "x" }).username).toBe("ali");
  });
});
