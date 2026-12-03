import { describe, expect, it } from "vitest";
import { isSlotWithinRestaurantHours } from "./restaurant-availability";

const schedule = [{ dayOfWeek: 1, opensAt: "09:00", closesAt: "18:00", isOpen: "yes" as const }];

describe("restaurant schedule validation", () => {
  it("accepts a slot contained inside business hours in its configured timezone", () => {
    expect(isSlotWithinRestaurantHours(schedule, "table-1", new Date("2026-12-07T05:00:00Z"), new Date("2026-12-07T06:00:00Z"), "Asia/Kolkata")).toBe(true);
  });
  it("rejects a slot outside opening hours or on a closed day", () => {
    expect(isSlotWithinRestaurantHours(schedule, "table-1", new Date("2026-12-07T13:00:00Z"), new Date("2026-12-07T14:00:00Z"), "Asia/Kolkata")).toBe(false);
    expect(isSlotWithinRestaurantHours(schedule, "table-1", new Date("2026-12-08T05:00:00Z"), new Date("2026-12-08T06:00:00Z"), "Asia/Kolkata")).toBe(false);
  });
  it("uses a resource-specific schedule in preference to business hours", () => {
    expect(isSlotWithinRestaurantHours([...schedule, { resourceId: "table-1", dayOfWeek: 1, opensAt: "12:00", closesAt: "17:00", isOpen: "yes" }], "table-1", new Date("2026-12-07T05:00:00Z"), new Date("2026-12-07T06:00:00Z"), "Asia/Kolkata")).toBe(false);
  });
});
