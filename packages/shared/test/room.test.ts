import { describe, expect, test } from "bun:test";
import { CreateRoomSchema, JoinRoomSchema, RoomCodeSchema, UpdateRoomSettingsSchema } from "../src/index.ts";

describe("room schemas", () => {
  test("room codes are trimmed and upper-cased", () => {
    expect(RoomCodeSchema.parse(" abc234 ")).toBe("ABC234");
  });

  test.each(["ABC23", "ABC2345", "ABCD10", "ABCDEO", "ABCDEI", "AB CD2"])("rejects code %p", (code) => {
    expect(JoinRoomSchema.safeParse({ code }).success).toBe(false);
  });

  test("create room validates capacity and game id", () => {
    const base = { name: "Akşam Masası", gameId: "okey", visibility: "PUBLIC", capacity: 4 } as const;
    expect(CreateRoomSchema.safeParse(base).success).toBe(true);
    expect(CreateRoomSchema.safeParse({ ...base, capacity: 1 }).success).toBe(false);
    expect(CreateRoomSchema.safeParse({ ...base, capacity: 9 }).success).toBe(false);
    expect(CreateRoomSchema.safeParse({ ...base, gameId: "../etc" }).success).toBe(false);
    expect(CreateRoomSchema.safeParse({ ...base, ownerId: "someone" }).success).toBe(false);
  });

  test("settings update requires at least one field", () => {
    expect(UpdateRoomSettingsSchema.safeParse({}).success).toBe(false);
    expect(UpdateRoomSettingsSchema.safeParse({ capacity: 3 }).success).toBe(true);
  });
});
