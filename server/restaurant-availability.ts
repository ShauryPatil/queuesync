type ScheduleWindow = {
  resourceId?: string | null;
  dayOfWeek: number;
  opensAt: string;
  closesAt: string;
  isOpen: "yes" | "no";
};

function localParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return {
    day: weekdays.indexOf(values.weekday),
    minute: Number(values.hour) * 60 + Number(values.minute),
  };
}

/** Validates a published interval against the resource's schedule, falling back to business hours. */
export function isSlotWithinRestaurantHours(
  schedules: ScheduleWindow[],
  resourceId: string,
  startsAt: Date,
  endsAt: Date,
  timeZone: string,
) {
  if (!(startsAt instanceof Date) || !(endsAt instanceof Date) || endsAt <= startsAt) return false;
  const resourceSchedules = schedules.filter(schedule => schedule.resourceId === resourceId);
  const windows = resourceSchedules.length ? resourceSchedules : schedules.filter(schedule => !schedule.resourceId);
  if (!windows.length) return false;

  const start = localParts(startsAt, timeZone);
  const end = localParts(endsAt, timeZone);
  return windows.some(window => {
    if (window.isOpen !== "yes" || window.dayOfWeek !== start.day) return false;
    const [openHour, openMinute] = window.opensAt.split(":").map(Number);
    const [closeHour, closeMinute] = window.closesAt.split(":").map(Number);
    const opens = openHour * 60 + openMinute;
    const closes = closeHour * 60 + closeMinute;
    const overnight = closes <= opens;
    const closeDay = (start.day + (overnight ? 1 : 0)) % 7;
    const closeMinuteOfDay = end.day === closeDay ? end.minute : -1;
    const endIsWithinWindow = overnight
      ? end.day === start.day && end.minute >= opens || end.day === closeDay && closeMinuteOfDay <= closes
      : end.day === start.day && end.minute <= closes;
    return start.minute >= opens && endIsWithinWindow;
  });
}

/** Shared schedule-window validation for clinic professionals and rooms. */
export const isSlotWithinResourceHours = isSlotWithinRestaurantHours;

/** Clinic appointments must fit both clinic opening hours and the provider/room shift. */
export function isSlotWithinClinicHours(
  schedules: ScheduleWindow[],
  resourceId: string,
  startsAt: Date,
  endsAt: Date,
  timeZone: string,
) {
  const businessWindows = schedules.filter(schedule => !schedule.resourceId);
  const resourceWindows = schedules.filter(schedule => schedule.resourceId === resourceId);
  const within = (windows: ScheduleWindow[]) => isSlotWithinResourceHours(windows, resourceId, startsAt, endsAt, timeZone);
  if (!businessWindows.length || !within(businessWindows)) return false;
  return !resourceWindows.length || within(resourceWindows);
}

/** Salon appointments require both business opening hours and a staff-specific shift. */
export function isSlotWithinSalonHours(
  schedules: ScheduleWindow[],
  resourceId: string,
  startsAt: Date,
  endsAt: Date,
  timeZone: string,
) {
  const staffWindows = schedules.filter(schedule => schedule.resourceId === resourceId);
  return staffWindows.length > 0 && isSlotWithinClinicHours(schedules, resourceId, startsAt, endsAt, timeZone);
}
