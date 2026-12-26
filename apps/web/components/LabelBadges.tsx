"use client";

import { LabelChip } from "@/components/workspace/LabelChip";
import { Tooltip } from "@/components/Tooltip";
import type { EmailMessageCellLabel } from "@/components/EmailMessageCellLabels";
import { cn } from "@/utils";

const MAX_VISIBLE_LABELS = 2;

export function LabelBadges({
  labels,
  className,
}: {
  labels: EmailMessageCellLabel[];
  className?: string;
}) {
  if (labels.length === 0) return null;

  const visibleLabels = labels.slice(0, MAX_VISIBLE_LABELS);
  const overflowLabels = labels.slice(MAX_VISIBLE_LABELS);

  return (
    <div className={cn("flex shrink-0 items-center gap-1", className)}>
      {visibleLabels.map((label) => (
        <LabelChip
          key={label.id}
          name={label.name}
          color={label.color}
          className="max-w-[140px] font-medium"
        />
      ))}
      {overflowLabels.length > 0 && (
        <Tooltip content={overflowLabels.map((l) => l.name).join(", ")}>
          <span className="inline-flex items-center rounded-md bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
            +{overflowLabels.length}
          </span>
        </Tooltip>
      )}
    </div>
  );
}
