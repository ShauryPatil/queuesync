import { describe, expect, it } from "vitest";
import { isSlotWithinSalonHours } from "./restaurant-availability";

const mondaySalon = { dayOfWeek: 1, opensAt: "09:00", closesAt: "18:00", isOpen: "yes" as const };
const staffMorning = { resourceId: "stylist-1", dayOfWeek: 1, opensAt: "09:00", closesAt: "13:00", isOpen: "yes" as const };
const staffAfternoon = { resourceId: "stylist-1", dayOfWeek: 1, opensAt: "14:00", closesAt: "18:00", isOpen: "yes" as const };

describe("salon professional availability", () => {
  it("requires the appointment interval to fit both salon and staff hours", () => {
    expect(isSlotWithinSalonHours([mondaySalon, staffMorning, staffAfternoon], "stylist-1", new Date("2026-12-07T04:30:00Z"), new Date("2026-12-07T05:30:00Z"), "Asia/Kolkata")).toBe(true);
    expect(isSlotWithinSalonHours([mondaySalon, staffMorning, staffAfternoon], "stylist-1", new Date("2026-12-07T02:30:00Z"), new Date("2026-12-07T03:30:00Z"), "Asia/Kolkata")).toBe(false);
  });

  it("treats split shifts as breaks and rejects times that cross them", () => {
    expect(isSlotWithinSalonHours([mondaySalon, staffMorning, staffAfternoon], "stylist-1", new Date("2026-12-07T07:30:00Z"), new Date("2026-12-07T08:00:00Z"), "Asia/Kolkata")).toBe(false);
    expect(isSlotWithinSalonHours([mondaySalon, staffMorning, staffAfternoon], "stylist-1", new Date("2026-12-07T08:30:00Z"), new Date("2026-12-07T09:15:00Z"), "Asia/Kolkata")).toBe(true);
  });

  it("rejects appointments when salon hours are missing or closed", () => {
    expect(isSlotWithinSalonHours([staffMorning], "stylist-1", new Date("2026-12-07T04:30:00Z"), new Date("2026-12-07T05:30:00Z"), "Asia/Kolkata")).toBe(false);
    expect(isSlotWithinSalonHours([{ ...mondaySalon, isOpen: "no" }, staffMorning], "stylist-1", new Date("2026-12-07T04:30:00Z"), new Date("2026-12-07T05:30:00Z"), "Asia/Kolkata")).toBe(false);
    expect(isSlotWithinSalonHours([mondaySalon], "stylist-1", new Date("2026-12-07T04:30:00Z"), new Date("2026-12-07T05:30:00Z"), "Asia/Kolkata")).toBe(false);
  });
});
