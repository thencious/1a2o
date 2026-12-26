import { LabelChip } from "@/components/workspace/LabelChip";
import { itemLabels } from "@/utils/automation/labels";
import type { MonthEvent } from "@/utils/calendar/month-types";

export function EventLabels({ event }: { event: MonthEvent }) {
  return itemLabels(event).map((name) => (
    <LabelChip
      key={name}
      name={name}
      domain="calendars"
      className="ml-1 rounded px-1 py-0 align-baseline text-[10px] font-normal leading-3 before:rounded"
    />
  ));
}
