import { describe, expect, it } from "vitest";
import { isSlotWithinClinicHours } from "./restaurant-availability";

const mondayClinic = { dayOfWeek: 1, opensAt: "09:00", closesAt: "18:00", isOpen: "yes" as const };
const providerMorning = { resourceId: "doctor-1", dayOfWeek: 1, opensAt: "09:00", closesAt: "13:00", isOpen: "yes" as const };
const providerAfternoon = { resourceId: "doctor-1", dayOfWeek: 1, opensAt: "14:00", closesAt: "18:00", isOpen: "yes" as const };

describe("clinic appointment hours", () => {
  it("requires both clinic hours and the selected professional's hours", () => {
    const schedules = [mondayClinic, providerMorning, providerAfternoon];
    expect(isSlotWithinClinicHours(schedules, "doctor-1", new Date("2026-12-07T05:00:00Z"), new Date("2026-12-07T05:45:00Z"), "Asia/Kolkata")).toBe(true);
    expect(isSlotWithinClinicHours(schedules, "doctor-1", new Date("2026-12-07T07:45:00Z"), new Date("2026-12-07T08:00:00Z"), "Asia/Kolkata")).toBe(false);
  });

  it("supports split shifts and closes a provider outside their configured windows", () => {
    const schedules = [mondayClinic, providerMorning, providerAfternoon];
    expect(isSlotWithinClinicHours(schedules, "doctor-1", new Date("2026-12-07T07:00:00Z"), new Date("2026-12-07T07:45:00Z"), "Asia/Kolkata")).toBe(false);
    expect(isSlotWithinClinicHours(schedules, "doctor-1", new Date("2026-12-07T09:00:00Z"), new Date("2026-12-07T09:45:00Z"), "Asia/Kolkata")).toBe(true);
  });

  it("rejects availability when clinic opening hours are missing or closed", () => {
    expect(isSlotWithinClinicHours([providerMorning], "doctor-1", new Date("2026-12-07T05:00:00Z"), new Date("2026-12-07T05:45:00Z"), "Asia/Kolkata")).toBe(false);
    expect(isSlotWithinClinicHours([{ ...mondayClinic, isOpen: "no" }], "doctor-1", new Date("2026-12-07T05:00:00Z"), new Date("2026-12-07T05:45:00Z"), "Asia/Kolkata")).toBe(false);
  });
});
