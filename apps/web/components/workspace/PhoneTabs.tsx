import { EllipsisVertical } from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import { applySavedOrder } from "@/utils/workspace/item-order";
import { workspaceTabs } from "@/utils/workspace/navigation";

const primary = Object.entries(workspaceTabs).map(([id, tab]) => ({
  id,
  ...tab,
}));

export function phoneTabs(
  order: string[],
  { pinContacts, hideAgents }: { pinContacts: boolean; hideAgents?: boolean },
) {
  return applySavedOrder(primary, order).filter(
    ({ id }) =>
      (id !== "contacts" || pinContacts) && (id !== "agents" || !hideAgents),
  );
}

// The workspace and the paired Agents editor use the same icon strip. Only
// tab IDs cross the Android boundary, never a URL, an account or a credential.
export function PhoneTabs({
  active,
  tabs,
  attention,
  alert,
  moreOpen,
  onSelect,
  renderTab,
}: {
  active: string;
  tabs: ReturnType<typeof phoneTabs>;
  attention?: Record<string, number>;
  alert?: ReactNode;
  moreOpen?: boolean;
  onSelect: (id: string) => void;
  renderTab?: (
    button: ReactElement,
    tab: { id: string; name: string },
  ) => ReactNode;
}) {
  const items = [...tabs, { id: "more", name: "More", icon: EllipsisVertical }];
  return (
    <nav
      aria-label="Main navigation"
      data-mobile-tabs={items.map((tab) => tab.id).join(",")}
      data-section-navigation=""
      className="flex w-full shrink-0 items-stretch border-border border-t bg-sidebar px-1 pb-[env(safe-area-inset-bottom)] text-sidebar-foreground"
    >
      {items.map(({ id, name, icon: Icon }) => {
        const current = active === id;
        const button = (
          <button
            key={id}
            type="button"
            aria-label={name}
            aria-current={current ? "page" : undefined}
            aria-expanded={id === "more" ? moreOpen : undefined}
            aria-haspopup={id === "more" ? "dialog" : undefined}
            data-section-item={id}
            onClick={() => onSelect(id)}
            className="flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg py-1 text-muted-foreground outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring active:text-foreground aria-current:text-foreground aria-expanded:text-foreground"
          >
            <span
              className={`relative grid h-9 w-[min(100%,48px)] place-items-center rounded-xl ${current || (id === "more" && moreOpen) ? "bg-sidebar-accent text-foreground" : ""}`}
            >
              <Icon className="size-5" strokeWidth={current ? 2.2 : 1.75} />
              {id === "more" ? (
                alert
              ) : attention?.[id] ? (
                <span className="absolute top-1 right-1 size-1.5 rounded-full bg-attention" />
              ) : null}
            </span>
            <span className="hidden text-[11px] leading-3 min-[640px]:block [@media(max-height:480px)]:hidden">
              {name}
            </span>
          </button>
        );
        return renderTab && id !== "more"
          ? renderTab(button, { id, name })
          : button;
      })}
    </nav>
  );
}
