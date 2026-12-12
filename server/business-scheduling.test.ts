import { describe, expect, it } from "vitest";
import { businessLocalDateTimeToUtc, checkBookingAdvanceLimits, checkDatedBusinessExceptions, hasReachedDailyBookingLimit, isSlotWithinBusinessHoursAndExceptions, type DatedBusinessException } from "./business-scheduling";

const tz = "Asia/Kolkata";
const at = (value: string) => new Date(value);
const exception = (kind: DatedBusinessException["kind"], start: string, end: string): DatedBusinessException => ({ kind, startsAt: at(start), endsAt: at(end), isActive: "yes" });

describe("dated business scheduling", () => {
  it("converts business-local date and times and rejects invalid daylight-saving local times", () => {
    expect(businessLocalDateTimeToUtc("2026-12-25", "09:00", tz)?.toISOString()).toBe("2026-12-25T03:30:00.000Z");
    expect(businessLocalDateTimeToUtc("2026-02-30", "09:00", tz)).toBeNull();
    expect(businessLocalDateTimeToUtc("2026-03-08", "02:30", "America/New_York")).toBeNull();
  });

  it("blocks full-day and partial closures but ignores inactive and non-overlapping closures", () => {
    const allDay = exception("closed", "2026-12-25T00:00:00.000Z", "2026-12-26T00:00:00.000Z");
    const partial = exception("closed", "2026-12-25T10:00:00.000Z", "2026-12-25T12:00:00.000Z");
    expect(checkDatedBusinessExceptions([allDay], at("2026-12-25T06:00:00Z"), at("2026-12-25T07:00:00Z"), tz).reason).toBe("closed");
    expect(checkDatedBusinessExceptions([partial], at("2026-12-25T10:30:00Z"), at("2026-12-25T11:00:00Z"), tz).allowed).toBe(false);
    expect(checkDatedBusinessExceptions([partial], at("2026-12-25T08:00:00Z"), at("2026-12-25T09:00:00Z"), tz).allowed).toBe(true);
    expect(checkDatedBusinessExceptions([{ ...allDay, isActive: "no" }], at("2026-12-25T06:00:00Z"), at("2026-12-25T07:00:00Z"), tz).allowed).toBe(true);
  });

  it("overrides weekly business hours only inside configured special hours; closures take precedence", () => {
    const schedules = [{ resourceId: null, dayOfWeek: 5, opensAt: "09:00", closesAt: "17:00", isOpen: "yes" as const }];
    const open = exception("special_hours", "2026-12-25T03:30:00Z", "2026-12-25T06:30:00Z");
    const during = at("2026-12-25T04:30:00Z");
    const end = at("2026-12-25T05:00:00Z");
    const nextDay = at("2026-12-26T04:30:00Z");
    for (const preset of ["CUSTOM", "RESTAURANT", "CLINIC", "SALON"]) {
      expect(isSlotWithinBusinessHoursAndExceptions({ preset, timezone: tz }, schedules, [open], "resource-1", during, end, false)).toBe(true);
    }
    expect(checkDatedBusinessExceptions([open], at("2026-12-25T07:00:00Z"), at("2026-12-25T07:30:00Z"), tz).reason).toBe("outside_special_hours");
    expect(checkDatedBusinessExceptions([open], nextDay, at("2026-12-26T05:00:00Z"), tz).specialHoursOverride).toBe(false);
    expect(checkDatedBusinessExceptions([open, exception("closed", "2026-12-25T04:45:00Z", "2026-12-25T05:15:00Z")], during, end, tz).allowed).toBe(false);
  });

  it("retains professional schedule requirements for salons while allowing optional rooms", () => {
    const open = exception("special_hours", "2026-12-25T03:30:00Z", "2026-12-25T06:30:00Z");
    const starts = at("2026-12-25T04:30:00Z");
    const ends = at("2026-12-25T05:00:00Z");
    expect(isSlotWithinBusinessHoursAndExceptions({ preset: "SALON", timezone: tz }, [], [open], "stylist", starts, ends)).toBe(false);
    expect(isSlotWithinBusinessHoursAndExceptions({ preset: "SALON", timezone: tz }, [], [open], "room", starts, ends, false)).toBe(true);
    const staff = [{ resourceId: "stylist", dayOfWeek: 5, opensAt: "09:00", closesAt: "18:00", isOpen: "yes" as const }];
    expect(isSlotWithinBusinessHoursAndExceptions({ preset: "SALON", timezone: tz }, staff, [open], "stylist", starts, ends)).toBe(true);
  });

  it("enforces optional advance and per-day booking limits without limiting existing defaults", () => {
    const now = at("2026-12-08T06:00:00Z");
    expect(checkBookingAdvanceLimits({}, at("2026-12-08T06:00:00Z"), now, tz)).toBeNull();
    expect(checkBookingAdvanceLimits({ minimumAdvanceMinutes: 60 }, at("2026-12-08T06:30:00Z"), now, tz)).toBe("minimum_advance");
    expect(checkBookingAdvanceLimits({ maximumAdvanceDays: 1 }, at("2026-12-10T03:30:00Z"), now, tz)).toBe("maximum_advance");
    expect(hasReachedDailyBookingLimit(undefined, 100)).toBe(false);
    expect(hasReachedDailyBookingLimit(2, 1)).toBe(false);
    expect(hasReachedDailyBookingLimit(2, 2)).toBe(true);
  });
});
