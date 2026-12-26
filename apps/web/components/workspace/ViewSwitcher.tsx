import type { ReactNode } from "react";
import styles from "./ViewSwitcher.module.css";

export function ViewSwitcher<T extends string | boolean>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: ReactNode; shortcut?: string }>;
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div
      data-theme="view-switcher"
      className={`${styles.switcher} ${className ?? ""}`}
      role="group"
      aria-label={label}
    >
      {options.map((option) => (
        <button
          key={String(option.value)}
          type="button"
          aria-pressed={option.value === value}
          aria-keyshortcuts={option.shortcut}
          title={
            option.shortcut ? `${option.label} (${option.shortcut})` : undefined
          }
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
