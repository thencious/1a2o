"use client";

import { Play } from "lucide-react";
import { useId } from "react";
import { cn } from "@/utils";

export function RuleOptions({
  section,
  summary,
  expanded,
  onToggle,
}: {
  section: string;
  summary: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  const id = useId();
  const description = !expanded && summary;
  return (
    <button
      type="button"
      aria-label={`More options for ${section.toLowerCase()}`}
      aria-expanded={expanded}
      aria-describedby={description ? id : undefined}
      className="flex w-full min-w-0 cursor-pointer select-none items-center gap-1.5 rounded-sm text-left text-xs font-normal text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-sm:min-h-7"
      onClick={onToggle}
    >
      <Play
        aria-hidden="true"
        className={cn("size-2 shrink-0 fill-current", expanded && "rotate-90")}
      />
      <span className="shrink-0">More options</span>
      {description && (
        <span id={id} className="truncate" title={description}>
          · {description}
        </span>
      )}
    </button>
  );
}
