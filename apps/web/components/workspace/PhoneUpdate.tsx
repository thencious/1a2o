import { ArrowDownToLine, LoaderCircle, X } from "lucide-react";
import { useState } from "react";

export function PhoneUpdate({
  id,
  onApply,
  busy = false,
  label = "Update available",
}: {
  id: string;
  onApply: () => void;
  busy?: boolean;
  label?: string;
}) {
  const [dismissed, dismiss] = useState("");
  if (id === dismissed) return null;
  const Icon = busy ? LoaderCircle : ArrowDownToLine;
  return (
    <div
      role="status"
      className="flex w-full shrink-0 items-center justify-center border-t border-border bg-sidebar px-1 text-sm text-foreground"
    >
      <button
        type="button"
        className="flex min-h-11 min-w-0 flex-1 items-center justify-center gap-2 pl-11 font-medium active:bg-sidebar-accent"
        onClick={onApply}
        disabled={busy}
      >
        <Icon
          className={`size-4 shrink-0 text-attention ${busy ? "animate-spin" : ""}`}
        />
        {busy ? "Updating…" : label}
      </button>
      <button
        type="button"
        className="grid size-11 shrink-0 place-items-center text-muted-foreground active:text-foreground"
        aria-label="Dismiss update"
        onClick={() => dismiss(id)}
        disabled={busy}
      >
        <X className="size-4" />
      </button>
    </div>
  );
}
