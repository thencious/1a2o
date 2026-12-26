import { Button } from "@/components/ui/button";
import {
  TrashIcon,
  MoreHorizontalIcon,
  ClockIcon,
  SparklesIcon,
  PenLineIcon,
} from "lucide-react";
import { RulePanel } from "./RuleSectionCard";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

function DeleteButton({
  onClick,
  ariaLabel,
}: {
  onClick: () => void;
  ariaLabel: string;
}) {
  return (
    <Button
      size="iconSm"
      variant="ghost"
      type="button"
      aria-label={ariaLabel}
      onClick={onClick}
    >
      <TrashIcon className="size-4 text-muted-foreground" />
    </Button>
  );
}

function OptionsMenu({
  onAddDelay,
  onRemoveDelay,
  hasDelay,
  onUsePrompt,
  onUseLabel,
  isPromptMode,
  onSetManually,
  onUseAiDraft,
  isManualMode,
  extraOptions,
}: {
  onAddDelay?: () => void;
  onRemoveDelay?: () => void;
  hasDelay?: boolean;
  onUsePrompt?: () => void;
  onUseLabel?: () => void;
  isPromptMode?: boolean;
  onSetManually?: () => void;
  onUseAiDraft?: () => void;
  isManualMode?: boolean;
  extraOptions?: React.ReactNode;
}) {
  const hasOptions =
    onAddDelay ||
    onRemoveDelay ||
    onUsePrompt ||
    onUseLabel ||
    onSetManually ||
    onUseAiDraft ||
    extraOptions;

  if (!hasOptions) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size="iconSm"
          variant="ghost"
          type="button"
          aria-label="More options"
        >
          <MoreHorizontalIcon className="size-4 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {extraOptions}
        {onUsePrompt && !isPromptMode && (
          <DropdownMenuItem onClick={onUsePrompt}>
            <SparklesIcon className="mr-2 size-4" />
            Use prompt
          </DropdownMenuItem>
        )}
        {onUseLabel && isPromptMode && (
          <DropdownMenuItem onClick={onUseLabel}>
            <SparklesIcon className="mr-2 size-4" />
            Use label
          </DropdownMenuItem>
        )}
        {onSetManually && !isManualMode && (
          <DropdownMenuItem onClick={onSetManually}>
            <PenLineIcon className="mr-2 size-4" />
            Set content manually
          </DropdownMenuItem>
        )}
        {onUseAiDraft && isManualMode && (
          <DropdownMenuItem onClick={onUseAiDraft}>
            <SparklesIcon className="mr-2 size-4" />
            Use AI draft
          </DropdownMenuItem>
        )}
        {onAddDelay && !hasDelay && (
          <DropdownMenuItem onClick={onAddDelay}>
            <ClockIcon className="mr-2 size-4" />
            Add delay
          </DropdownMenuItem>
        )}
        {onRemoveDelay && hasDelay && (
          <DropdownMenuItem onClick={onRemoveDelay}>
            <ClockIcon className="mr-2 size-4" />
            Remove delay
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type RuleStepProps = React.ComponentProps<typeof OptionsMenu> & {
  onRemove?: () => void;
  leftContent: React.ReactNode;
  rightContent: React.ReactNode;
  removeAriaLabel?: string;
  actionNumber: number;
};

export function RuleStep({
  onRemove,
  leftContent,
  rightContent,
  removeAriaLabel = "Remove step",
  actionNumber,
  ...options
}: RuleStepProps) {
  return (
    <RulePanel label={`Action ${actionNumber}`}>
      <div className="flex min-w-0 items-center gap-1.5">
        <div className="min-w-0 flex-1">{leftContent}</div>
        {onRemove && (
          <div className="flex shrink-0 items-center">
            <OptionsMenu {...options} />
            <DeleteButton onClick={onRemove} ariaLabel={removeAriaLabel} />
          </div>
        )}
      </div>
      <div className="min-w-0 space-y-3 has-[:not(div)]:mt-3">
        {rightContent}
      </div>
    </RulePanel>
  );
}
