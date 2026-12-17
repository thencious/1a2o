"use client";

import { type DragEvent, useEffect, useState } from "react";
import { Ban, Paperclip } from "lucide-react";

export function useFileDrop({
  disabled,
  allowDirectories,
  onFiles,
}: {
  disabled?: string;
  allowDirectories?: boolean;
  onFiles: (files: File[]) => string | undefined;
}) {
  const [hint, setHint] = useState<{ blocked?: string; dropped?: true }>();

  useEffect(() => {
    if (!hint?.dropped) return;
    const timer = window.setTimeout(() => setHint(undefined), 3000);
    return () => window.clearTimeout(timer);
  }, [hint]);

  const blockReason = (data: DataTransfer) =>
    disabled ||
    (!allowDirectories &&
    Array.from(data.items).some(
      (item) => item.webkitGetAsEntry?.()?.isDirectory,
    )
      ? "Drop files, not folders"
      : undefined);

  return {
    hint,
    dropProps: {
      onDragOverCapture(event: DragEvent<HTMLElement>) {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        event.stopPropagation();
        const blocked = blockReason(event.dataTransfer);
        event.dataTransfer.dropEffect = blocked ? "none" : "copy";
        if (hint?.dropped || !hint || hint.blocked !== blocked)
          setHint({ blocked });
      },
      onDragLeave(event: DragEvent<HTMLElement>) {
        const next = event.relatedTarget;
        if (!(next instanceof Node) || !event.currentTarget.contains(next))
          setHint(undefined);
      },
      onDropCapture(event: DragEvent<HTMLElement>) {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        event.stopPropagation();
        const files = Array.from(event.dataTransfer.files);
        const blocked =
          blockReason(event.dataTransfer) ||
          (files.length ? onFiles(files) : "No files could be read");
        setHint(blocked ? { blocked, dropped: true } : undefined);
      },
    },
  };
}

export function FileDropHint({
  hint,
}: {
  hint: ReturnType<typeof useFileDrop>["hint"];
}) {
  if (!hint) return null;
  const Icon = hint.blocked ? Ban : Paperclip;
  return (
    <div className="pointer-events-none absolute inset-0 z-30 grid place-items-center rounded-md border-2 border-dashed border-muted-foreground/60 bg-background/90 px-4">
      <span
        role="status"
        className={
          hint.blocked
            ? "flex items-center gap-2 text-muted-foreground"
            : "flex items-center gap-2 text-foreground"
        }
      >
        <Icon aria-hidden="true" className="size-4 shrink-0" />
        {hint.blocked || "Drop files to attach"}
      </span>
    </div>
  );
}
