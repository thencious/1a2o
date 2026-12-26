"use client";

import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";

export function RuleNotFoundState() {
  return (
    <Empty className="min-h-56 border">
      <EmptyHeader>
        <EmptyTitle>Automation not found</EmptyTitle>
        <EmptyDescription>
          This automation no longer exists. It may have been deleted.
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
