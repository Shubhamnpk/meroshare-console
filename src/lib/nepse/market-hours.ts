const NPT = "Asia/Kathmandu";
const OPEN_MINUTE = 11 * 60;
const CLOSE_MINUTE = 15 * 60;

function nptParts(date: Date) {
  const values = new Intl.DateTimeFormat("en-US", {
    timeZone: NPT,
    weekday: "short",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
  }).formatToParts(date);
  const part = (type: string) => values.find((item) => item.type === type)?.value ?? "0";
  return {
    weekday: part("weekday"),
    year: Number(part("year")),
    month: Number(part("month")),
    day: Number(part("day")),
    minute: Number(part("hour")) * 60 + Number(part("minute")),
  };
}

const SESSION_DAYS = new Set(["Mon", "Tue", "Wed", "Thu", "Fri"]);

/** Scheduled NEPSE continuous trading window, Monday–Friday Nepal time (holidays excluded by live status). */
export function isNepseScheduledSession(date = new Date()): boolean {
  const local = nptParts(date);
  return SESSION_DAYS.has(local.weekday) && local.minute >= OPEN_MINUTE && local.minute < CLOSE_MINUTE;
}

/** Time until the next scheduled opening. During the expected session, probe status again in a minute. */
export function msUntilNextNepseOpen(date = new Date()): number {
  const local = nptParts(date);
  if (SESSION_DAYS.has(local.weekday) && local.minute >= OPEN_MINUTE && local.minute < CLOSE_MINUTE) {
    return 60_000;
  }

  const localMidnightUtc = Date.UTC(local.year, local.month - 1, local.day);
  for (let daysAhead = 0; daysAhead <= 7; daysAhead += 1) {
    const candidate = new Date(localMidnightUtc + daysAhead * 86_400_000);
    const weekday = new Intl.DateTimeFormat("en-US", { timeZone: NPT, weekday: "short" }).format(candidate);
    if (!SESSION_DAYS.has(weekday)) continue;
    const openUtc = Date.UTC(candidate.getUTCFullYear(), candidate.getUTCMonth(), candidate.getUTCDate(), 5, 15);
    const delay = openUtc - date.getTime();
    if (delay > 0) return delay;
  }
  return 60_000;
}

/** Live NEPSE series need minute freshness in session; closed hours cache to the next scheduled open. */
export function nepseLiveTtl(date = new Date()): number {
  return isNepseScheduledSession(date) ? 60_000 : Math.max(1_000, msUntilNextNepseOpen(date));
}
