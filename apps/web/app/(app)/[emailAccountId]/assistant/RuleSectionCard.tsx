import { TypographyH3 } from "@/components/Typography";
import { StepName } from "@/components/RuleHelp";
import { cn } from "@/utils";
import { PickerMenuClass } from "@/components/ui/picker-menu";

export function RulePanel({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <PickerMenuClass.Provider value="rule-picker-menu">
      <div
        role="group"
        aria-label={label}
        className={cn(
          "rule-panel min-w-0 rounded-xl border border-border p-2 sm:p-3 dark:border-white/15",
          className,
        )}
      >
        {children}
      </div>
    </PickerMenuClass.Provider>
  );
}

export function RuleSectionCard({
  icon: Icon,
  color,
  title,
  optional,
  trailing,
  errors,
  children,
  className,
}: {
  icon: React.ComponentType<{ className?: string }>;
  color: "blue" | "green" | "violet";
  title: "Trigger" | "Prompt" | "Action";
  optional?: boolean;
  trailing?: React.ReactNode;
  errors?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <div className="flex flex-wrap items-center gap-3">
        <Icon
          className={cn("size-5", {
            "text-blue-600 dark:text-blue-400": color === "blue",
            "text-violet-600 dark:text-violet-400": color === "violet",
            "text-green-600 dark:text-green-400": color === "green",
          })}
        />
        <TypographyH3 className="text-base">
          <StepName name={title} />
        </TypographyH3>
        {optional && (
          <span className="text-xs font-normal text-muted-foreground">
            Optional
          </span>
        )}
        {trailing}
      </div>

      {errors && <div className="mt-2">{errors}</div>}

      {title === "Action" ? (
        <div className="mt-2 space-y-2">{children}</div>
      ) : (
        <RulePanel label={`${title} settings`} className="mt-2 space-y-2">
          {children}
        </RulePanel>
      )}
    </div>
  );
}
