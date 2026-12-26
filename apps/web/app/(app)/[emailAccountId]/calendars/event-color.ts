import type { CSSProperties } from "react";

// The stripe identifies the calendar. Text and fill always change together.
export function calendarEventColor(hue: number): CSSProperties {
  return {
    backgroundColor: `light-dark(hsl(${hue} 56% 85%), hsl(${hue} 40% 19%))`,
    color: `light-dark(hsl(${hue} 63% 22%), hsl(${hue} 65% 85%))`,
    borderColor: `light-dark(hsl(${hue} 74% 43%), hsl(${hue} 82% 60%))`,
  };
}
