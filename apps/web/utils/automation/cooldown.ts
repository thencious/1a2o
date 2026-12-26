import { z } from "zod";

export const oneDay = 86_400_000;
export const cooldownUnits = [
  { name: "Days", short: "d", ms: oneDay, max: 9999 },
  { name: "Hours", short: "h", ms: 3_600_000, max: 23 },
  { name: "Minutes", short: "m", ms: 60_000, max: 59 },
  { name: "Seconds", short: "s", ms: 1000, max: 59 },
  { name: "Milliseconds", short: "ms", ms: 1, max: 999 },
] as const;

export const cooldownSchema = z
  .number()
  .int()
  .min(0)
  .max(10_000 * oneDay - 1)
  .optional();
type Unit = (typeof cooldownUnits)[number];

export function cooldownPart(value: number, unit: Unit) {
  return Math.floor(value / unit.ms) % (unit.max + 1);
}

export function changeCooldownPart(value: number, unit: Unit, part: number) {
  const bounded = Math.min(unit.max, Math.max(0, Math.trunc(part)));
  return value + (bounded - cooldownPart(value, unit)) * unit.ms;
}

export function describeCooldown(value: number) {
  return (
    cooldownUnits
      .flatMap((unit) => {
        const part = cooldownPart(value, unit);
        return part ? [`${part}${unit.short}`] : [];
      })
      .join(" ") || "Off"
  );
}

export function withCooldown(title: string, value?: number) {
  return value ? `${title} · ${describeCooldown(value)} cooldown` : title;
}
