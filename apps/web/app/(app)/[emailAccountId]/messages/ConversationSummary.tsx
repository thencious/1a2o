import { memo } from "react";
import { Users } from "lucide-react";
import { LabelChip } from "@/components/workspace/LabelChip";
import type { MessageDraft } from "@/utils/beeper/message-drafts";
import type { Conversation } from "@/utils/beeper/types";
import { messageDisplayTime } from "@/utils/messages/display-time";
import type { RoomPresence } from "@/utils/messages/presence";
import { ConversationPresence } from "./ConversationPresence";

export const ConversationSummary = memo(function ConversationSummary({
  item,
  statuses,
}: {
  item: Conversation & { draft?: MessageDraft };
  statuses: RoomPresence;
}) {
  return (
    <>
      <div className="flex items-center gap-1.5">
        {item.group && (
          <Users className="size-3 shrink-0 text-muted-foreground" />
        )}
        {item.ruleLabel && (
          <LabelChip
            name={item.ruleLabel}
            tone={messageTagTone(item.ruleLabel)}
            className="shrink-0 text-[10px]"
          />
        )}
        <ConversationPresence conversation={item} statuses={statuses} />
        <span
          className={`min-w-0 flex-1 truncate text-sm ${item.unread ? "font-semibold" : "font-medium"}`}
        >
          {item.title}
        </span>
        <time className="shrink-0 text-[10px] text-muted-foreground">
          {messageDisplayTime(item.time)}
        </time>
        {item.unread > 0 && (
          <span className="rounded-full bg-muted px-1.5 text-[10px]">
            {item.unread}
          </span>
        )}
      </div>
      <p className="mt-0.5 truncate text-xs text-muted-foreground">
        {item.draft && <span className="mr-1 text-rose-400">[Draft]</span>}
        {item.preview}
      </p>
    </>
  );
});

function messageTagTone(label: string) {
  switch (label.trim().toLowerCase()) {
    case "business":
      return "blue" as const;
    case "casual":
      return "green" as const;
    default:
      return "gray" as const;
  }
}
