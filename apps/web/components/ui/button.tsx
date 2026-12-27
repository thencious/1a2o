import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";

import { cn } from "@/utils";

const primaryAction =
  "bg-action text-action-foreground hover:bg-action-hover active:bg-action-active";

const buttonVariants = cva(
  "inline-flex items-center justify-center rounded-md text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 text-nowrap",
  {
    variants: {
      variant: {
        default: primaryAction,
        destructive:
          "bg-destructive text-destructive-foreground hover:bg-destructive/90",
        destructiveSoft:
          "border border-destructive/25 text-destructive hover:bg-destructive/10",
        destructiveGhost:
          "text-muted-foreground hover:bg-destructive/10 hover:text-destructive",
        outline:
          "border border-input bg-background text-foreground hover:bg-muted hover:text-accent-foreground",
        field: "ui-field",
        secondary: "bg-muted text-secondary-foreground hover:bg-accent",
        ghost: "text-foreground hover:bg-accent hover:text-accent-foreground",
        ghostMuted:
          "text-muted-foreground hover:bg-accent hover:text-foreground",
        link: "text-primary underline-offset-4 hover:underline",
        green: "ui-tone-green ui-tint hover:brightness-95",
        red: "ui-tone-red ui-tint hover:brightness-95",
        blue: "ui-tone-blue ui-tint hover:brightness-95",
        primaryBlack: primaryAction,
        primaryPill: "workspace-primary",
        gradient: primaryAction,
      },
      size: {
        default: "h-[var(--ui-touch)] px-4 py-2",
        xs: "h-6 rounded-sm px-1.5 text-xs",
        "xs-2": "h-7 rounded-md px-2 text-xs",
        sm: "h-[var(--ui-control-lg)] rounded-md px-3",
        inline: "h-auto px-1 py-1 text-xs",
        lg: "h-11 rounded-md px-8",
        icon: "h-[var(--ui-touch)] w-[var(--ui-touch)] flex-shrink-0",
        iconSm: "h-[var(--ui-control)] w-[var(--ui-control)] flex-shrink-0",
        iconXs:
          "h-[var(--ui-control-sm)] w-[var(--ui-control-sm)] flex-shrink-0",
        icon2xs: "h-6 w-6 flex-shrink-0",
      },
      loading: {
        true: "opacity-50 cursor-not-allowed",
      },
    },
    compoundVariants: [
      {
        variant: ["default", "primaryBlack", "gradient", "primaryPill"],
        size: ["default", "sm", "lg"],
        className: "rounded-full",
      },
    ],
    defaultVariants: {
      variant: "default",
      size: "default",
      loading: false,
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  Icon?: React.ElementType;
  loading?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant,
      size,
      asChild = false,
      loading = false,
      children,
      Icon,
      ...props
    },
    ref,
  ) => {
    const Comp = asChild ? Slot : "button";
    const type = props.type ?? "button";
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, loading, className }))}
        ref={ref}
        type={type}
        disabled={loading || props.disabled}
        {...props}
      >
        {loading || Icon ? (
          <>
            {loading ? (
              <Loader2
                className={cn(
                  "size-4 shrink-0 animate-spin",
                  !!children && "mr-2",
                )}
              />
            ) : Icon ? (
              <Icon className={cn("size-4 shrink-0", !!children && "mr-2")} />
            ) : null}
            {children}
          </>
        ) : (
          children
        )}
      </Comp>
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
