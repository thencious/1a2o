import type { ComponentProps, FormEventHandler, ReactNode } from "react";

export function MailListToolbarSurface({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex shrink-0 items-center gap-1 px-2 py-2 md:gap-2 md:px-3 md:py-3 max-md:[&>button]:min-h-10 max-md:[&>button]:min-w-10 max-md:[&>div]:min-h-10 ${className}`}
    >
      {children}
    </div>
  );
}

export function MailSearchSurface({
  children,
  searchIcon,
  controls,
  active = false,
  className = "",
  onSubmit,
  ...surfaceProps
}: Omit<ComponentProps<"div">, "onSubmit"> & {
  children: ReactNode;
  searchIcon: ReactNode;
  controls?: ReactNode;
  active?: boolean;
  className?: string;
  onSubmit: FormEventHandler<HTMLFormElement>;
}) {
  return (
    <div
      {...surfaceProps}
      className={`ui-search relative ${active ? "border-[hsl(var(--border-strong))]" : ""} ${className}`}
    >
      <form
        role="search"
        onSubmit={onSubmit}
        className="flex h-full min-w-0 flex-1 items-center gap-2 px-2.5"
      >
        {searchIcon}
        {children}
      </form>
      {controls}
    </div>
  );
}
