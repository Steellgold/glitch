export type CourseWindow = {
  readonly intervalMinutes: number;
  readonly jitterMinutes: number;
  readonly startHour: number;
  readonly endHour: number;
  readonly timeZone: string;
};

const MINUTE = 60_000;

/** Wall clock of an instant in a time zone */
const localParts = (timestamp: number, timeZone: string) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    })
      .formatToParts(new Date(timestamp))
      .map((part) => [
        part.type,
        Number(part.value)
      ])
  );
  return {
    year: parts.year ?? 0,
    month: parts.month ?? 1,
    day: parts.day ?? 1,
    hour: parts.hour ?? 0,
    minute: parts.minute ?? 0
  };
};

/** Epoch ms of a wall clock time in a time zone (the zone offset is read at the given reference instant) */
const fromLocal = (reference: number, timeZone: string, local: {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}) => {
  const now = localParts(reference, timeZone);
  const offset = Date.UTC(now.year, now.month - 1, now.day, now.hour, now.minute) - Math.floor(reference / MINUTE) * MINUTE;
  return Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute) - offset;
};

/**
 * Next course instant: the interval from now plus a random jitter, moved into the daily window of the school time zone
 * (before the window opens: at its opening; after it closes: at the next opening).
 * ponytail: the zone offset is read at the reference instant, so a daylight saving change inside the shift is off by an hour at most.
 */
export const nextCourseAt = (now: number, window: CourseWindow, random: number) => {
  const jitter = Math.round((random * 2 - 1) * window.jitterMinutes) * MINUTE;
  const candidate = now + window.intervalMinutes * MINUTE + jitter;
  const local = localParts(candidate, window.timeZone);

  if (local.hour >= window.startHour && local.hour < window.endHour) return candidate;

  // Move to the opening of the window, today when it has not opened yet, otherwise tomorrow:
  const opening = {
    ...local,
    hour: window.startHour,
    minute: Math.round(random * 30)
  };
  const todayOpening = fromLocal(candidate, window.timeZone, opening);
  return local.hour < window.startHour ? todayOpening : todayOpening + 24 * 60 * MINUTE;
};
