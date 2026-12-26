"use client";

import { useState } from "react";
import {
  RefreshCw,
  RotateCcw,
  Shuffle,
  TriangleAlert,
  UserRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@/components/ui/tooltip";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "@/components/ui/popover";
import { AgentAvatar, type ConversationAvatar } from "./AgentAvatar";

const neutral = "var(--ui-status-pending)";
export const agentStatusColors = {
  Connected: "var(--ui-status-connected)",
  Working: "var(--ui-status-working)",
  Connecting: neutral,
  Reconnecting: neutral,
  Disconnected: "var(--ui-status-unavailable)",
  "CLI exited": "var(--ui-status-unavailable)",
  "Choose chat": neutral,
};

export function AgentStatus({
  status,
  avatar,
  detail,
  onRetry,
  onChangePicture,
  onResetPicture,
}: {
  status: keyof typeof agentStatusColors;
  avatar?: ConversationAvatar | null;
  detail?: string;
  onRetry?: () => void;
  onChangePicture?: () => void;
  onResetPicture?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const hitArea =
    "inline-flex size-[25px] shrink-0 items-center justify-center rounded-[5px] focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-1";
  const trigger = (
    <TooltipTrigger asChild>
      <button
        type="button"
        className={hitArea}
        aria-label={
          onChangePicture
            ? "Agent profile picture"
            : onRetry
              ? "Reconnect"
              : status
        }
        onClick={onChangePicture ? undefined : onRetry}
        onDoubleClick={(event) => {
          if (!onChangePicture) return;
          event.stopPropagation();
          setOpen(false);
          setHovered(false);
          onChangePicture();
        }}
      >
        {avatar === undefined ? (
          <TriangleAlert aria-label={status} className="size-4 text-red-500" />
        ) : (
          <span
            role="status"
            aria-label={status}
            className="relative inline-flex size-full items-center justify-center rounded-[5px]"
            style={{ backgroundColor: "var(--agent-background)" }}
          >
            {avatar ? (
              <AgentAvatar avatar={avatar} />
            ) : (
              <UserRound className="size-4 text-muted-foreground" />
            )}
            {/* SVG keeps the fractional stroke at every display scale. */}
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 size-full"
              viewBox="0 0 25 25"
              fill="none"
            >
              <rect
                x="0.7"
                y="0.7"
                width="23.6"
                height="23.6"
                rx="4.3"
                stroke="var(--agent-status-color)"
                strokeWidth="1.4"
              />
            </svg>
          </span>
        )}
      </button>
    </TooltipTrigger>
  );
  return (
    <Tooltip
      disableHoverableContent
      open={!open && hovered}
      onOpenChange={setHovered}
    >
      {onChangePicture ? (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>{trigger}</PopoverTrigger>
          <PopoverContent
            data-agent-options=""
            aria-label="Agent profile picture"
            side="bottom"
            align="start"
            sideOffset={6}
            collisionPadding={8}
            className="flex w-fit max-w-[calc(100vw-1rem)] flex-col rounded-xl border-input bg-card p-1 text-foreground shadow-lg dark:border-input dark:text-foreground"
          >
            {onRetry && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="justify-start gap-2"
                onClick={() => {
                  setOpen(false);
                  onRetry();
                }}
              >
                <RefreshCw className="size-4" />
                Reconnect
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="justify-start gap-2"
              onClick={onChangePicture}
            >
              <Shuffle className="size-4" />
              Change profile picture
            </Button>
            {onResetPicture && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="justify-start gap-2"
                onClick={() => {
                  onResetPicture();
                  setOpen(false);
                }}
              >
                <RotateCcw className="size-4" />
                Restore original
              </Button>
            )}
          </PopoverContent>
        </Popover>
      ) : (
        trigger
      )}
      <TooltipContent
        side="bottom"
        align="start"
        collisionPadding={8}
        className="max-w-72 whitespace-pre-line break-words"
      >
        <span className="block font-medium">{status}</span>
        {detail && <span className="block">{detail}</span>}
        {!onChangePicture && onRetry && (
          <span className="block">Click to retry</span>
        )}
      </TooltipContent>
    </Tooltip>
  );
}
