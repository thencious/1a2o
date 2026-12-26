import type * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2",
  {
    variants: {
      variant: {
        default:
          "border-transparent bg-action text-action-foreground hover:bg-action-hover",
        secondary:
          "border-transparent bg-muted text-foreground hover:bg-accent",
        destructive:
          "border-transparent bg-destructive text-destructive-foreground hover:bg-destructive/90",
        outline: "border-border text-foreground",
        green: "ui-tint ui-tone-green",
        red: "ui-tint ui-tone-red",
        success: "ui-tint ui-tone-green",
        warning: "ui-tint ui-tone-yellow",
        info: "ui-tint ui-tone-blue",
        muted: "border-transparent bg-muted text-muted-foreground",
      },
      size: {
        default: "",
        sm: "gap-1.5 rounded-md px-2 text-xs font-medium",
        xs: "gap-1 rounded-md px-1.5 text-[10px] font-medium",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, size, ...props }: BadgeProps) {
  return (
    <span
      className={cn(badgeVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export { Badge, badgeVariants };
