function dateTimeParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const value = (type: string) => parts.find(part => part.type === type)?.value ?? "";
  return { year: Number(value("year")), month: Number(value("month")), day: Number(value("day")), hour: Number(value("hour")), minute: Number(value("minute")) };
}

function dateParts(date: Date, timeZone: string) {
  const { year, month, day } = dateTimeParts(date, timeZone);
  return { year, month, day };
}

export function analyticsDateKey(date: Date, timeZone: string) {
  const { year, month, day } = dateParts(date, timeZone);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function analyticsLocalMidnight(dateKey: string, timeZone: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) throw new Error("Invalid analytics date.");
  const [year, month, day] = dateKey.split("-").map(Number);
  const target = Date.UTC(year, month - 1, day);
  let candidate = target;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const represented = dateTimeParts(new Date(candidate), timeZone);
    const representedUtc = Date.UTC(represented.year, represented.month - 1, represented.day, represented.hour, represented.minute);
    candidate += target - representedUtc;
  }
  if (analyticsDateKey(new Date(candidate), timeZone) !== dateKey) throw new Error("Could not resolve the business-local analytics date.");
  return new Date(candidate);
}

function shiftDateKey(dateKey: string, days: number) {
  const [year, month, day] = dateKey.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}-${String(shifted.getUTCDate()).padStart(2, "0")}`;
}

export function analyticsRangeBounds(now: Date, timeZone: string, daysBack: number) {
  const today = analyticsDateKey(now, timeZone);
  return { from: analyticsLocalMidnight(shiftDateKey(today, -daysBack), timeZone), to: now };
}
