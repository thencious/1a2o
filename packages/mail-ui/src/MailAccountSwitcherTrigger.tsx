import type { ComponentProps, ReactNode } from "react";

export function MailAccountSwitcherTrigger({
  icon,
  indicator,
  label,
  email,
  className = "",
  ...buttonProps
}: Omit<ComponentProps<"button">, "children"> & {
  icon: ReactNode;
  indicator: ReactNode;
  label: string;
  email?: string | null;
}) {
  return (
    <button
      type="button"
      {...buttonProps}
      title={buttonProps.title ?? (email || label)}
      aria-label={
        buttonProps["aria-label"] ?? (email ? `${label} ${email}` : label)
      }
      className={`flex h-8 shrink-0 items-center justify-center gap-1 rounded-lg border border-border bg-background px-2 font-medium text-foreground text-xs transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 max-md:h-10 ${className}`}
    >
      {icon}
      <span data-account-label="" className="truncate">
        {label}
      </span>
      {indicator}
    </button>
  );
}
