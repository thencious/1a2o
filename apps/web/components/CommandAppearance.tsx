import type { CSSProperties } from "react";

export const commandChip: CSSProperties = {
  display: "block",
  height: "100%",
  width: "auto",
  maxWidth: "100%",
  fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace",
  lineHeight: 1,
  color: "inherit",
  boxSizing: "border-box",
  margin: 0,
  padding: "0 0.35em",
  border: 0,
  borderRadius: 4,
  minWidth: 0,
  minHeight: 0,
  outline: "none",
  boxShadow: "none",
  background:
    "color-mix(in srgb, currentColor 12%, var(--command-surface, Canvas))",
};

export function CommandCaption({
  label = "AI command",
  inline = false,
}: {
  label?: string;
  inline?: boolean;
}) {
  return (
    <span
      data-command-caption=""
      aria-hidden="true"
      style={{
        ...(inline
          ? {
              maxWidth: "100%",
              overflow: "hidden",
              textOverflow: "ellipsis",
              flexShrink: 0,
            }
          : {
              position: "absolute" as const,
              insetInlineStart: 0,
              top: "calc(100% + 1px)",
              background: "var(--command-surface, Canvas)",
            }),
        font: "9px/1 system-ui, sans-serif",
        whiteSpace: "nowrap",
        color: inline
          ? "currentColor"
          : "color-mix(in srgb, currentColor 65%, var(--command-surface, Canvas))",
        opacity: inline ? 0.7 : undefined,
        pointerEvents: "none",
      }}
    >
      {label}
    </span>
  );
}
