"use client";

import { Tags } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useMobileWorkspace } from "@/hooks/useMobileWorkspace";

export function useTagBar(filtered: boolean) {
  const { mobile } = useMobileWorkspace();
  const [expanded, setExpanded] = useState(false);
  return {
    visible: !mobile || expanded,
    control: mobile && (
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="relative size-8 shrink-0 rounded-lg aria-expanded:bg-accent"
        aria-label={expanded ? "Hide tags" : "Show tags"}
        aria-expanded={expanded}
        onClick={() => setExpanded((open) => !open)}
      >
        <Tags className="size-3.5" />
        {filtered && (
          <>
            <span className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-foreground" />
            <span className="sr-only">Filter active</span>
          </>
        )}
      </Button>
    ),
  };
}
