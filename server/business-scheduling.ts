import { isSlotWithinClinicHours, isSlotWithinResourceHours, isSlotWithinRestaurantHours, isSlotWithinSalonHours } from "./restaurant-availability";

export type DatedBusinessException = {
  kind: "closed" | "special_hours";
  startsAt: Date;
  endsAt: Date;
  isActive: "yes" | "no";
};

export type BookingLimits = {
  minimumAdvanceMinutes?: number;
  maximumAdvanceDays?: number;
  maximumBookingsPerCustomerPerDay?: number;
};

function zonedParts(date: Date, timeZone: string) {
  const values = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date).map(part => [part.type, part.value]));
  return { year: Number(values.year), month: Number(values.month), day: Number(values.day), hour: Number(values.hour), minute: Number(values.minute) };
}

export function businessDateKey(date: Date, timeZone: string) {
  const parts = zonedParts(date, timeZone);
  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

/** Convert a business-local date/time into UTC, rejecting invalid and skipped DST times. */
export function businessLocalDateTimeToUtc(date: string, time: string, timeZone: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
  const target = Date.UTC(year, month - 1, day, hour, minute);
  if (new Date(target).getUTCFullYear() !== year || new Date(target).getUTCMonth() !== month - 1 || new Date(target).getUTCDate() !== day) return null;
  let candidate = target;
  try {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const actual = zonedParts(new Date(candidate), timeZone);
      const represented = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute);
      candidate += target - represented;
    }
    const result = new Date(candidate);
    const resolved = zonedParts(result, timeZone);
    return resolved.year === year && resolved.month === month && resolved.day === day && resolved.hour === hour && resolved.minute === minute
      ? result
      : null;
  } catch {
    return null;
  }
}

export function checkDatedBusinessExceptions(
  exceptions: DatedBusinessException[],
  startsAt: Date,
  endsAt: Date,
  timeZone: string,
) {
  const active = exceptions.filter(item => item.isActive === "yes");
  if (active.some(item => item.kind === "closed" && item.startsAt < endsAt && item.endsAt > startsAt)) {
    return { allowed: false, specialHoursOverride: false, reason: "closed" as const };
  }
  const date = businessDateKey(startsAt, timeZone);
  const specialHours = active.filter(item => item.kind === "special_hours" && businessDateKey(item.startsAt, timeZone) === date);
  if (!specialHours.length) return { allowed: true, specialHoursOverride: false, reason: null };
  const contained = specialHours.some(item => item.startsAt <= startsAt && item.endsAt >= endsAt);
  return { allowed: contained, specialHoursOverride: true, reason: contained ? null : "outside_special_hours" as const };
}

export function isSlotWithinBusinessHoursAndExceptions(
  business: { preset: string; timezone: string },
  schedules: Array<{ resourceId?: string | null; dayOfWeek: number; opensAt: string; closesAt: string; isOpen: "yes" | "no" }>,
  exceptions: DatedBusinessException[],
  resourceId: string,
  startsAt: Date,
  endsAt: Date,
  requireResourceScheduleForSpecialHours = business.preset === "SALON",
) {
  const dated = checkDatedBusinessExceptions(exceptions, startsAt, endsAt, business.timezone);
  if (!dated.allowed) return false;
  const resourceSchedule = schedules.filter(schedule => schedule.resourceId === resourceId);
  if (dated.specialHoursOverride) {
    if (resourceSchedule.length) return isSlotWithinResourceHours(resourceSchedule, resourceId, startsAt, endsAt, business.timezone);
    return !requireResourceScheduleForSpecialHours;
  }
  if (business.preset === "RESTAURANT") return isSlotWithinRestaurantHours(schedules, resourceId, startsAt, endsAt, business.timezone);
  if (business.preset === "CLINIC") return isSlotWithinClinicHours(schedules, resourceId, startsAt, endsAt, business.timezone);
  if (business.preset === "SALON") return isSlotWithinSalonHours(schedules, resourceId, startsAt, endsAt, business.timezone);
  if (!schedules.length) return true;
  return isSlotWithinResourceHours(schedules, resourceId, startsAt, endsAt, business.timezone);
}

export function checkBookingAdvanceLimits(limits: BookingLimits, startsAt: Date, now: Date, timeZone: string) {
  const minMinutes = limits.minimumAdvanceMinutes ?? 0;
  if (startsAt.getTime() < now.getTime() + minMinutes * 60_000) return "minimum_advance" as const;
  const maxDays = limits.maximumAdvanceDays;
  if (maxDays !== undefined) {
    const startDate = businessDateKey(startsAt, timeZone);
    const today = businessDateKey(now, timeZone);
    const [sy, sm, sd] = startDate.split("-").map(Number);
    const [ty, tm, td] = today.split("-").map(Number);
    const calendarDays = (Date.UTC(sy, sm - 1, sd) - Date.UTC(ty, tm - 1, td)) / 86_400_000;
    if (calendarDays > maxDays) return "maximum_advance" as const;
  }
  return null;
}

export function hasReachedDailyBookingLimit(limit: number | undefined, existingBookings: number) {
  return limit !== undefined && existingBookings >= limit;
}
