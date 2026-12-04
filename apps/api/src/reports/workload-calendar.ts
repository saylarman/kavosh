type Calendar = {
  timezone: string;
  weekday: number | null;
  localTime: string;
};

const day = 86_400_000;

/** Skip nonexistent local times, choose only the earlier instant of a repeated hour. */
export function nextWorkloadSlot(calendar: Calendar, after: Date): Date {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: calendar.timezone,
    calendar: "gregory",
    numberingSystem: "latn",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  function localTimestamp(instant: number) {
    const parts = Object.fromEntries(
      formatter.formatToParts(instant).map(({ type, value }) => [type, value]),
    );
    return Date.UTC(
      +parts.year,
      +parts.month - 1,
      +parts.day,
      +parts.hour,
      +parts.minute,
    );
  }
  const [hours, minutes] = calendar.localTime.split(":").map(Number);
  const firstDay = new Date(localTimestamp(+after)).setUTCHours(0, 0, 0, 0);
  for (let offset = 0; offset < 15; offset++) {
    const date = firstDay + offset * day;
    if (
      calendar.weekday !== null &&
      new Date(date).getUTCDay() !== calendar.weekday
    )
      continue;
    const wanted = date + (hours * 60 + minutes) * 60_000;
    const offsets = [wanted - day, wanted, wanted + day].map(
      (reference) => localTimestamp(reference) - reference,
    );
    const possible = offsets
      .map((offset) => wanted - offset)
      .filter((instant) => localTimestamp(instant) === wanted);
    const chosen = Math.min(...possible);
    if (Number.isFinite(chosen) && chosen > +after) return new Date(chosen);
  }
  throw new RangeError("No workload slot found");
}
