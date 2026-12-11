import { getTimeZoneOffsetMs, isValidTimeZone } from "@inboxzero/scheduling";

export type TimezoneEntry = {
  zone: string;
  city: string;
  genericName: string | null;
  offsetMinutes: number;
  offsetLabel: string;
};

export function getSupportedTimezonesWithOffsets(
  current?: string,
): TimezoneEntry[] {
  const intlWithSupportedValues = Intl as typeof Intl & {
    supportedValuesOf?: (key: "timeZone") => string[];
  };
  const zones = intlWithSupportedValues.supportedValuesOf?.("timeZone") ?? [];
  const allZones = new Set([
    ...zones,
    "UTC",
    Intl.DateTimeFormat().resolvedOptions().timeZone,
  ]);
  if (current) allZones.add(current);
  const now = new Date();
  return [...allZones]
    .filter(isValidTimeZone)
    .map((zone) => {
      const offsetMinutes = getTimezoneOffsetMinutes(zone, now);
      return {
        zone,
        city: getTimezoneCity(zone),
        genericName: getTimezoneGenericName(zone, now),
        offsetMinutes,
        offsetLabel: formatOffsetLabel(offsetMinutes),
      };
    })
    .sort((a, b) => {
      if (a.offsetMinutes !== b.offsetMinutes) {
        return a.offsetMinutes - b.offsetMinutes;
      }
      return a.zone.localeCompare(b.zone);
    });
}

export function getAccountTimezone(timezone: string | null | undefined) {
  return timezone && isValidTimeZone(timezone) ? timezone : "UTC";
}

export function getTimezoneOffsetMinutes(zone: string, now: Date): number {
  try {
    return Math.round(getTimeZoneOffsetMs(now, zone) / 60_000);
  } catch {
    return 0;
  }
}

export function formatOffsetLabel(offsetMinutes: number): string {
  const sign = offsetMinutes < 0 ? "-" : "+";
  const abs = Math.abs(offsetMinutes);
  const hours = Math.floor(abs / 60);
  const minutes = abs % 60;
  return `GMT ${sign}${hours}:${minutes.toString().padStart(2, "0")}`;
}

function getTimezoneCity(zone: string): string {
  const lastSegment = zone.split("/").pop() || zone;
  return lastSegment.replaceAll("_", " ");
}

function getTimezoneGenericName(zone: string, date: Date): string | null {
  try {
    const name = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      timeZoneName: "longGeneric",
    })
      .formatToParts(date)
      .find((part) => part.type === "timeZoneName")?.value;
    // Zones without a name fall back to a bare offset like "GMT+03:00".
    return name && !name.startsWith("GMT") ? name : null;
  } catch {
    return null;
  }
}
