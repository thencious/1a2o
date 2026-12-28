"use client";

import { Pin, PinOff, Settings } from "lucide-react";
import { useLocalStorage } from "usehooks-ts";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useState } from "react";
import { useSidebarOrder } from "@/components/ReorderableSidebarTabs";
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
} from "@/components/ui/context-menu";
import { applySavedOrder } from "@/utils/workspace/item-order";
import {
  useRevealWorkspace,
  useVisibleWorkspacePathname,
} from "@/components/WorkspaceRetention";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";
import { useAndroidApp, usePhoneAgents } from "@/hooks/useAndroidApp";
import { useNavigation } from "@/hooks/useAppNavigation";
import { useAttention } from "@/hooks/useAttention";
import { useOpenSettings } from "@/hooks/useOpenSettings";
import { useSidebarAccount } from "@/hooks/useSidebarAccount";
import { prefixPath } from "@/utils/path";
import { workspaceTabs } from "@/utils/workspace/navigation";
import { MoveMenuItems } from "./MoveMenuItems";
import { PhoneTabs, phoneTabs } from "./PhoneTabs";
import { MobileUpdateNotice } from "./MobileUpdateNotice";
import { NavigationAlertDot, WorkspaceAlerts } from "./WorkspaceAlerts";

export function MobileNavigation({ release }: { release: string | null }) {
  const { emailAccountId, manageItems, moreItems } = useNavigation();
  const { isAllAccounts } = useSidebarAccount();
  const { savedOrder, saveOrder } = useSidebarOrder();
  const { data: attention } = useAttention();
  const router = useRouter();
  const openSettings = useOpenSettings();
  const pathname = useVisibleWorkspacePathname();
  const reveal = useRevealWorkspace();
  const android = useAndroidApp();
  const phoneAgents = usePhoneAgents();
  const [open, setOpen] = useState(false);
  const [pinContacts, setPinContacts] = useLocalStorage(
    "1a2o.phone.pinContacts",
    false,
  );
  const ContactsIcon = workspaceTabs.contacts.icon;
  const PinIcon = pinContacts ? PinOff : Pin;
  const active = pathname.split("/")[2] ?? "";
  const secondary = [
    ...manageItems.filter((item) => !Object.hasOwn(workspaceTabs, item.id)),
    ...moreItems,
  ];
  const tabs = phoneTabs(savedOrder, {
    pinContacts,
    hideAgents: android && !phoneAgents,
  });
  const visible = tabs.map((tab) => tab.id);
  const ordered = applySavedOrder(manageItems, savedOrder).map(
    (item) => item.id,
  );
  useEffect(() => {
    if (active === "home" && emailAccountId)
      router.replace(prefixPath(emailAccountId, workspaceTabs.mail.path), {
        scroll: false,
      });
  }, [active, emailAccountId, router]);

  function select(id: string) {
    if (id === "more") return setOpen((prev) => !prev);
    setOpen(false);
    if (id === "settings") return openSettings();
    if (id === "agents" && phoneAgents) {
      window.location.assign("onea2o://agents");
      return;
    }
    const target = [...manageItems, ...moreItems].find((tab) => tab.id === id);
    let href = target?.href;
    if (active === "mail" && id === "mail") {
      href = prefixPath(
        emailAccountId,
        isAllAccounts
          ? "/mail?accountScope=all&split=all"
          : "/mail?accountScope=single",
      );
    }
    if (href && !reveal?.(href)) router.push(href, { scroll: false });
  }

  const fromAgents = useEffectEvent((event: Event) => {
    const id = (event as CustomEvent).detail;
    if (id === "more" || (id !== "agents" && visible.includes(id))) select(id);
  });
  useEffect(() => {
    if (!phoneAgents) return;
    const go = (event: Event) => fromAgents(event);
    window.addEventListener("1a2o:tab", go);
    return () => window.removeEventListener("1a2o:tab", go);
  }, [phoneAgents]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div data-mobile-dock="" className="relative z-30 w-full shrink-0">
          {android && <MobileUpdateNotice release={release} />}
          <PhoneTabs
            active={visible.includes(active) ? active : "more"}
            tabs={tabs}
            attention={attention?.counts}
            alert={<NavigationAlertDot />}
            onSelect={select}
            moreOpen={open}
            renderTab={(button, { id, name }) => (
              <ContextMenu key={id}>
                <ContextMenuTrigger asChild>{button}</ContextMenuTrigger>
                <ContextMenuContent aria-label={`Reorder ${name}`}>
                  <MoveMenuItems
                    id={id}
                    order={ordered}
                    visible={visible}
                    onMove={saveOrder}
                  />
                </ContextMenuContent>
              </ContextMenu>
            )}
          />
        </div>
      </PopoverAnchor>
      <PopoverContent
        aria-label="More tabs"
        side="top"
        align="end"
        sideOffset={6}
        collisionPadding={8}
        avoidCollisions={false}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onInteractOutside={(event) => {
          if (
            event.target instanceof Element &&
            event.target.closest("[data-mobile-tabs]")
          )
            event.preventDefault();
        }}
        className="mr-2 max-h-[calc(100dvh-6rem)] w-64 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-2xl p-1.5 shadow-xl"
      >
        <div className="flex items-center px-1">
          <button
            type="button"
            aria-current={active === "contacts" ? "page" : undefined}
            className="flex min-h-11 flex-1 items-center gap-3 rounded-lg px-2 text-sm active:bg-muted aria-current:bg-muted"
            onClick={() => select("contacts")}
          >
            <ContactsIcon className="size-4" />
            {workspaceTabs.contacts.name}
          </button>
          <button
            type="button"
            aria-label={pinContacts ? "Unpin Contacts" : "Pin Contacts"}
            className="grid size-11 place-items-center rounded-lg text-muted-foreground active:bg-muted"
            onClick={() => setPinContacts(!pinContacts)}
          >
            <PinIcon className="size-4" />
          </button>
        </div>
        <div className="flex items-center border-b px-1">
          <button
            type="button"
            className="flex min-h-11 flex-1 items-center gap-3 rounded-lg px-2 text-sm active:bg-muted"
            onClick={() => select("settings")}
          >
            <Settings className="size-4" />
            Settings
          </button>
          <WorkspaceAlerts
            placement="sheet"
            onNavigate={() => setOpen(false)}
          />
        </div>
        <div className="px-3 pt-3 pb-1 text-xs font-medium text-muted-foreground">
          Tools
        </div>
        {secondary.map(({ id, name, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-current={active === id ? "page" : undefined}
            className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-sm active:bg-muted aria-current:bg-muted"
            onClick={() => select(id)}
          >
            <Icon className="size-4" />
            {name}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}
