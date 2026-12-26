import { itemLabels } from "@/utils/automation/labels";
import { memo } from "react";
import { Users } from "lucide-react";
import { LabelChip } from "@/components/workspace/LabelChip";
import { networkColor, networkName } from "@/utils/beeper/network";
import type { MessageDraft } from "@/utils/beeper/message-drafts";
import type { Conversation } from "@/utils/beeper/types";
import { messageDisplayTime } from "@/utils/messages/display-time";
import { presenceRooms, type RoomPresence } from "@/utils/messages/presence";
import {
  ConversationPresence,
  type useVisiblePresence,
} from "./ConversationPresence";

const stripeWidth = 3;
const stripeColor = (network: string) => networkColor(network, 50, 52);

// A conversation is a link on Home and a selectable button in Messages.
export function conversationRowProps(
  item: Conversation,
  networks: ReadonlySet<string>,
  observe: ReturnType<typeof useVisiblePresence>["observe"],
) {
  const rooms = presenceRooms(item);
  return {
    ref: rooms.length ? observe : undefined,
    "data-presence-rooms": rooms.length
      ? JSON.stringify(rooms.map((room) => room.id))
      : undefined,
    className:
      "relative block w-full border-b border-l-[3px] px-3 py-2 text-left text-foreground hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-pressed:bg-muted/60 aria-[current=true]:bg-muted/60",
    style: item.members
      ? { borderLeftWidth: 0, paddingLeft: 12 + stripeWidth * networks.size }
      : { borderLeftColor: stripeColor(item.network) },
  };
}

export const ConversationSummary = memo(function ConversationSummary({
  item,
  statuses,
  networks,
  showNetwork = false,
}: {
  item: Conversation & { draft?: MessageDraft };
  statuses: RoomPresence;
  networks: ReadonlySet<string>;
  showNetwork?: boolean;
}) {
  const labels = itemLabels(item);
  return (
    <>
      {item.members && (
        <span aria-hidden="true" className="absolute inset-y-0 left-0 flex">
          {[...networks].map((name) => (
            <span
              key={name}
              style={{ width: stripeWidth, background: stripeColor(name) }}
            />
          ))}
        </span>
      )}
      <div className="flex items-center gap-1.5">
        {item.group && (
          <Users className="size-3 shrink-0 text-muted-foreground" />
        )}
        {labels.length > 0 && (
          <div
            className="flex min-w-0 max-w-[50%] shrink items-center gap-1 overflow-hidden"
            title={labels.join(" · ")}
          >
            {labels.map((label) => (
              <LabelChip
                key={label}
                name={label}
                domain="messages"
                className="min-w-0 truncate text-[10px]"
              />
            ))}
          </div>
        )}
        <ConversationPresence conversation={item} statuses={statuses} />
        <span
          className={`min-w-0 truncate text-sm ${showNetwork ? "" : "flex-1"} ${item.unread ? "font-semibold" : "font-medium"}`}
        >
          {item.title}
        </span>
        {showNetwork && (
          <span className="min-w-0 shrink-[4] truncate text-[11px] text-muted-foreground">
            {networkName(item.network)}
          </span>
        )}
        <time className="ml-auto shrink-0 text-[10px] text-muted-foreground">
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
