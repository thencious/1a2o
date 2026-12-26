"use client";

/*
 * Adapted from: https://github.com/dubinc/dub
 *
 * Original work Copyright (c) 2023 Dub, Inc.
 * Licensed under AGPL-3.0
 *
 * This file may have been modified from the original.
 */
import { cn } from "@/utils";
import { cva, type VariantProps } from "class-variance-authority";
import { LayoutGroup, motion } from "motion/react";
import Link from "next/link";
import { type Dispatch, type SetStateAction, useId } from "react";
import { ArrowUpRight } from "lucide-react";
import { useProductAnalytics } from "@/hooks/useProductAnalytics";

const tabSelectButtonVariants = cva("p-4 transition-colors duration-75", {
  variants: {
    variant: {
      default:
        "text-muted-foreground data-[selected=true]:text-foreground data-[selected=false]:hover:text-foreground",
      pill: "rounded-md px-3 py-2 data-[selected=true]:bg-card data-[selected=true]:font-medium data-[selected=true]:text-foreground data-[selected=false]:hover:bg-muted",
      accent:
        "text-muted-foreground transition-[color,font-weight] data-[selected=true]:text-primary data-[selected=false]:hover:text-foreground data-[selected=true]:font-medium",
    },
  },
  defaultVariants: {
    variant: "default",
  },
});

const tabSelectIndicatorVariants = cva("absolute bottom-0 w-full", {
  variants: {
    variant: {
      default: "text-foreground",
      accent: "text-primary",
      pill: "",
    },
  },
  defaultVariants: {
    variant: "default",
  },
});

// A long strip of tabs can hide entire sections on a phone. Use the native
// picker at the small breakpoint with the same choices and selection callback.
export function PhoneSectionSelect<T extends string>({
  label,
  options,
  selected,
  onSelect,
}: {
  label: string;
  options: readonly { id: T; label: string }[];
  selected: T;
  onSelect: (id: T) => void;
}) {
  return (
    <select
      aria-label={label}
      value={selected}
      className="ui-field min-h-10 max-w-[65%] sm:hidden"
      onChange={(event) => onSelect(event.currentTarget.value as T)}
    >
      {options.map((item) => (
        <option key={item.id} value={item.id}>
          {item.label}
        </option>
      ))}
    </select>
  );
}

export function TabSelect<T extends string>({
  variant,
  options,
  selected,
  onSelect,
  className,
}: VariantProps<typeof tabSelectButtonVariants> & {
  options: { id: T; label: string; href?: string; target?: string }[];
  selected: string | null;
  onSelect?: Dispatch<SetStateAction<T>> | ((id: T) => void);
  className?: string;
}) {
  const layoutGroupId = useId();
  const analytics = useProductAnalytics();

  return (
    <div className={cn("flex text-sm", className)}>
      <LayoutGroup id={layoutGroupId}>
        {options.map(({ id, label, href, target }) => {
          const isSelected = id === selected;
          const content = (
            <>
              <button
                type="button"
                onClick={() => {
                  if (onSelect && !href) onSelect(id);
                  setTimeout(() => {
                    analytics.captureAction("tab_selected", {
                      tab: id,
                      tab_label: label,
                      has_href: Boolean(href),
                    });
                  }, 0);
                }}
                className={cn(
                  tabSelectButtonVariants({ variant }),
                  target === "_blank" && "group flex items-center gap-1.5",
                  isSelected
                    ? ""
                    : "text-muted-foreground hover:text-foreground",
                )}
                aria-pressed={href ? undefined : isSelected}
                data-selected={isSelected}
              >
                {label}
                {target === "_blank" && <ArrowUpRight className="size-2.5" />}
              </button>
              {isSelected && variant !== "pill" && (
                <motion.div
                  layoutId="indicator"
                  transition={{
                    duration: 0.1,
                  }}
                  className={tabSelectIndicatorVariants({ variant })}
                >
                  <div className="h-0.5 rounded-t-full bg-current" />
                </motion.div>
              )}
            </>
          );

          if (href) {
            return (
              <Link
                key={id}
                className="relative"
                href={href}
                target={target ?? undefined}
              >
                {content}
              </Link>
            );
          }

          return (
            <div key={id} className="relative">
              {content}
            </div>
          );
        })}
      </LayoutGroup>
    </div>
  );
}
