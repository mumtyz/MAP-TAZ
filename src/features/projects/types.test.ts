import { describe, expect, it } from "vitest";
import { parsePage, parseScope, parseSearch, parseSort } from "./types";
import { noticeText } from "./notices";

describe("query parameter parsing", () => {
  it("falls back to safe defaults for junk", () => {
    expect(parseScope("owned")).toBe("owned");
    expect(parseScope("everything")).toBe("all");
    expect(parseScope(undefined)).toBe("all");
    expect(parseSort("name")).toBe("name");
    expect(parseSort("; drop")).toBe("updated");
    expect(parsePage("3")).toBe(3);
    expect(parsePage("-1")).toBe(1);
    expect(parsePage("abc")).toBe(1);
    expect(parsePage(["2", "5"])).toBe(2);
    expect(parsePage("999999")).toBe(1);
  });
  it("trims and caps search text", () => {
    expect(parseSearch("  road ")).toBe("road");
    expect(parseSearch("x".repeat(500))).toHaveLength(100);
    expect(parseSearch(["a"])).toBe("");
  });
  it("only shows allow-listed notices", () => {
    expect(noticeText("role_updated")).toBe("Role updated.");
    expect(noticeText("<script>")).toBeUndefined();
    expect(noticeText("constructor")).toBeUndefined();
  });
});
