import { describe, expect, it } from "vitest";
import { analyticsDateKey, analyticsLocalMidnight, analyticsRangeBounds } from "../client/src/lib/analyticsDateRange";

describe("business-local analytics date filters", () => {
  it("starts the selected day at midnight in the business timezone", () => {
    const now = new Date("2026-12-10T20:00:00.000Z");
    const bounds = analyticsRangeBounds(now, "Asia/Kolkata", 0);
    expect(analyticsDateKey(now, "Asia/Kolkata")).toBe("2026-12-11");
    expect(bounds.from.toISOString()).toBe("2026-12-10T18:30:00.000Z");
    expect(bounds.to).toEqual(now);
  });

  it("resolves local midnight across daylight-saving offsets", () => {
    const start = analyticsLocalMidnight("2026-03-08", "America/Los_Angeles");
    expect(start.toISOString()).toBe("2026-03-08T08:00:00.000Z");
    expect(analyticsDateKey(start, "America/Los_Angeles")).toBe("2026-03-08");
  });
});
