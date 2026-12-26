import { ArrowLeft, ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import {
  useRevealWorkspace,
  useWorkspaceHref,
  useWorkspacePrefetch,
} from "@/components/WorkspaceRetention";
import { useSidebarAccount } from "@/hooks/useSidebarAccount";
import { prefixPath } from "@/utils/path";
import { workspaceTabs } from "@/utils/workspace/navigation";
import { panelNames, type PanelId } from "./home-layout";
import type { Box } from "./home-resize";
import styles from "./home.module.css";

export type Destination = PanelId | "assistant";

// A retained tab needs a fresh selection when reopening the same item.
export function useHomeVisit() {
  const [visit, setVisit] = useState("home");
  useEffect(() => {
    setVisit(crypto.randomUUID());
  }, []);
  return visit;
}

export function useHomeDestination(tab: Destination) {
  const { emailAccountId, isAllAccounts } = useSidebarAccount();
  return `${prefixPath(emailAccountId, `/${tab}`)}?accountScope=${isAllAccounts ? "all" : "single"}`;
}

export function WorkspaceLink({
  tab,
  children,
  className,
  title,
}: {
  tab: Destination;
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  const base = useHomeDestination(tab);
  const href = useWorkspaceHref(tab === "mail" ? `${base}&split=all` : base);
  const reveal = useRevealWorkspace();
  const prefetch = useWorkspacePrefetch();
  return (
    <Link
      href={href}
      prefetch={prefetch(href)}
      className={className}
      title={title}
      onNavigate={(event: { preventDefault(): void }) => {
        if (reveal?.(href)) event.preventDefault();
      }}
    >
      {children}
    </Link>
  );
}

export function HomeSection({
  tab,
  children,
  name,
  position,
  box,
}: {
  tab: PanelId;
  name: string;
  position: number;
  box?: Box;
  children: ReactNode;
}) {
  return (
    <section
      className={styles.panel}
      data-home-section={tab}
      aria-label={name}
      hidden={position < 0}
      style={{ ...box, order: position }}
    >
      <ErrorBoundary
        fallback={
          <WorkspaceLink tab={tab} className={styles.empty}>
            Open {name} <ArrowUpRight size={14} />
          </WorkspaceLink>
        }
      >
        {children}
      </ErrorBoundary>
    </section>
  );
}

export function SectionHeader({
  tab,
  children,
}: {
  tab: PanelId;
  children?: ReactNode;
}) {
  const Icon = workspaceTabs[tab].icon;
  const title = panelNames[tab];
  return (
    <header className={styles.sectionHeader} data-home-header="">
      <h2>
        <WorkspaceLink
          tab={tab}
          className={styles.sectionLink}
          title={`Open ${title}`}
        >
          <Icon size={14} aria-hidden="true" />
          {title}
          <ArrowUpRight className={styles.arrow} size={13} />
        </WorkspaceLink>
      </h2>
      {children}
    </header>
  );
}

export function DetailHeader({
  title,
  before,
  children,
  back,
  onBack,
  href,
  destination,
}: {
  title: string;
  before?: ReactNode;
  children?: ReactNode;
  back: string;
  onBack: () => void;
  href?: string;
  destination: string;
}) {
  return (
    <header className={styles.sectionHeader} data-home-header="">
      <button
        type="button"
        className={styles.iconButton}
        aria-label={back}
        title={back}
        data-mobile-back
        onClick={onBack}
      >
        <ArrowLeft size={16} />
      </button>
      <h2 className={styles.threadTitle} title={title}>
        {before}
        <span>{title}</span>
      </h2>
      {children}
      {href && (
        <Link
          href={href}
          className={styles.expandThread}
          prefetch={false}
          title={`Open in ${destination}`}
          aria-label={`Open in ${destination}`}
        >
          <ArrowUpRight size={16} />
        </Link>
      )}
    </header>
  );
}

export function Empty({
  children,
  loading = false,
}: {
  children: ReactNode;
  loading?: boolean;
}) {
  if (loading)
    return (
      <div role="status" aria-label="Loading" className={styles.loading} />
    );
  return <div className={styles.empty}>{children}</div>;
}
