import { describe, expect, it } from "vitest";
import { formatDate, formatRelativeTime } from "./format";

const now = new Date("2026-11-08T12:00:00Z");
const ago = (s: number) => new Date(now.getTime() - s * 1000);

describe("formatRelativeTime", () => {
  it("handles recent, hours, days and old dates", () => {
    expect(formatRelativeTime(ago(10), now)).toBe("just now");
    expect(formatRelativeTime(ago(5 * 60), now)).toBe("5 minutes ago");
    expect(formatRelativeTime(ago(3 * 3600), now)).toBe("3 hours ago");
    expect(formatRelativeTime(ago(86400), now)).toBe("yesterday");
    expect(formatRelativeTime(ago(40 * 86400), now)).toBe(formatDate(ago(40 * 86400)));
  });
  it("accepts ISO strings and formats dates in UTC", () => {
    expect(formatDate("2026-01-05T23:30:00Z")).toBe("5 Jan 2026");
  });
});
