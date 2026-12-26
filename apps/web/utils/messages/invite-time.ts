import { en, type ParsedResult } from "chrono-node";
import type { InviteLine } from "./invite";

// A model can select the meeting and its date but still apply the UTC
// offset twice. Verify the actual wall clock against the cited messages.
export function inviteTime(
  lines: InviteLine[],
  sourceIds: string[],
  start: string | null,
  end: string | null,
) {
  const source = new Set(sourceIds);
  const original = { start, end };
  if (!start) return original;
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (!source.has(line.id)) continue;
    const instant = new Date(line.time);
    if (!Number.isFinite(+instant)) continue;
    const clocks = en
      .parse(line.text, { instant, timezone: 0 })
      .filter(isClock);
    if (!clocks.length) continue;
    // Don't replace a later unzoned choice with an earlier zoned suggestion,
    // or guess which of several alternatives was accepted.
    if (clocks.length !== 1) return original;
    const clock = clocks[0];
    const offsetMinutes = clock.start.get("timezoneOffset");
    if (offsetMinutes === null || !clock.start.isCertain("timezoneOffset"))
      return original;

    // Interpret today, weekdays and bare times on the sender's calendar.
    // The computer's calendar may already be on the following day.
    const parsed = en
      .parse(
        line.text,
        { instant, timezone: offsetMinutes },
        { forwardDate: true },
      )
      .find((result) => result.index === clock.index && isClock(result));
    if (!parsed) return original;
    const time = parsed.start;
    const proposed = Date.parse(start);
    let verified = +time.date();
    if (!time.isCertain("day") && !time.isCertain("weekday")) {
      // A date may have been agreed in a different message. Keep that day
      // in the stated zone and apply only the explicitly agreed wall clock.
      const offset = offsetMinutes * 60_000;
      const day = new Date(proposed + offset);
      day.setUTCHours(
        time.get("hour")!,
        time.get("minute") ?? 0,
        time.get("second") ?? 0,
        0,
      );
      verified = +day - offset;
    }
    if (!Number.isFinite(verified)) return original;
    const duration = parsed.end
      ? +parsed.end.date() - +time.date()
      : end
        ? Date.parse(end) - proposed
        : null;
    const abbreviation = clock.text
      .match(/\b(?:[ecmp][ds]?t|[a-z]{2,4}t|utc)\b(?![+-])/gi)
      ?.at(-1)
      ?.toUpperCase();
    return {
      start: new Date(verified).toISOString(),
      end:
        duration === null ? null : new Date(verified + duration).toISOString(),
      sourceZone: { label: abbreviation, offsetMinutes },
    };
  }
  return original;
}

function isClock(result: ParsedResult) {
  return (
    result.start.isCertain("hour") &&
    /\d\s*[ap]\.?m\b|\d:\d{2}/i.test(result.text)
  );
}
