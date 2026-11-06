import { describe, expect, it } from "vitest";
import {
  SAVED_KEY,
  parseSaved,
  serializeSaved,
  toggleSaved,
  readSaved,
  writeSaved,
  type SavedStorage,
} from "../src/lib/saved";
function memory(initial: string | null = null) {
  let value = initial;
  const storage: SavedStorage = {
    getItem(key) {
      expect(key).toBe(SAVED_KEY);
      return value;
    },
    setItem(key, next) {
      expect(key).toBe(SAVED_KEY);
      value = next;
    },
  };
  return { storage, value: () => value };
}
describe("saved character ids", () => {
  it("round-trips only unique valid ids, not dossiers or corrupt values", () => {
    expect(
      parseSaved(
        '["stardust","stardust",7,null,{"slug":"black-terror"},"../bad","woman-in-red"]',
      ),
    ).toEqual(["stardust", "woman-in-red"]);
    expect(
      parseSaved(serializeSaved(["black-terror", "black-terror", "ogon-bat"])),
    ).toEqual(["black-terror", "ogon-bat"]);
  });
  it("treats malformed, non-array and absent data as an empty list", () => {
    for (const value of [
      null,
      "broken",
      '{"slug":"stardust"}',
      "true",
      "null",
      '"stardust"',
    ])
      expect(parseSaved(value)).toEqual([]);
  });
  it("toggles without mutating the input and rejects unsafe ids", () => {
    const ids = ["stardust"];
    expect(toggleSaved(ids, "black-terror")).toEqual([
      "stardust",
      "black-terror",
    ]);
    expect(toggleSaved(ids, "stardust")).toEqual([]);
    expect(toggleSaved(ids, "../other")).toEqual(ids);
    expect(ids).toEqual(["stardust"]);
  });
  it("reads and writes the device-local namespace", () => {
    const { storage, value } = memory();
    expect(readSaved(storage)).toEqual({ ids: [], available: true });
    expect(writeSaved(["stardust", "woman-in-red"], storage)).toBe(true);
    expect(value()).toBe('["stardust","woman-in-red"]');
    expect(readSaved(storage).ids).toEqual(["stardust", "woman-in-red"]);
  });
  it("recovers malformed stored data without disabling browsing", () => {
    const { storage } = memory("{broken");
    expect(readSaved(storage)).toEqual({ ids: [], available: true });
    expect(writeSaved(["stardust"], storage)).toBe(true);
    expect(readSaved(storage).ids).toEqual(["stardust"]);
  });
  it("reports read denial and write/quota failures without throwing or overwriting old data", () => {
    const denied: SavedStorage = {
      getItem() {
        throw new Error("denied");
      },
      setItem() {
        throw new Error("quota");
      },
    };
    expect(readSaved(denied)).toEqual({ ids: [], available: false });
    expect(writeSaved(["stardust"], denied)).toBe(false);
    const quota: SavedStorage = {
      getItem: () => '["stardust"]',
      setItem() {
        throw new Error("quota");
      },
    };
    expect(writeSaved(["black-terror"], quota)).toBe(false);
    expect(readSaved(quota).ids).toEqual(["stardust"]);
  });
});
