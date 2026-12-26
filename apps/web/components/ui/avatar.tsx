"use client";

import * as React from "react";
import * as AvatarPrimitive from "@radix-ui/react-avatar";

import { cn } from "@/utils";

const Avatar = React.forwardRef<
  React.ElementRef<typeof AvatarPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof AvatarPrimitive.Root>
>(({ className, ...props }, ref) => (
  <AvatarPrimitive.Root
    ref={ref}
    className={cn(
      "relative flex h-10 w-10 shrink-0 overflow-hidden rounded-full",
      className,
    )}
    {...props}
  />
));
Avatar.displayName = AvatarPrimitive.Root.displayName;

const AvatarImage = React.forwardRef<
  React.ElementRef<typeof AvatarPrimitive.Image>,
  React.ComponentPropsWithoutRef<typeof AvatarPrimitive.Image>
>(({ className, ...props }, ref) => (
  <AvatarPrimitive.Image
    ref={ref}
    className={cn("aspect-square h-full w-full", className)}
    {...props}
  />
));
AvatarImage.displayName = AvatarPrimitive.Image.displayName;

const AvatarFallback = React.forwardRef<
  React.ElementRef<typeof AvatarPrimitive.Fallback>,
  React.ComponentPropsWithoutRef<typeof AvatarPrimitive.Fallback>
>(({ className, ...props }, ref) => (
  <AvatarPrimitive.Fallback
    ref={ref}
    className={cn(
      "flex h-full w-full items-center justify-center rounded-full bg-muted",
      className,
    )}
    {...props}
  />
));
AvatarFallback.displayName = AvatarPrimitive.Fallback.displayName;

interface AvatarFallbackColorProps
  extends React.ComponentPropsWithoutRef<typeof AvatarPrimitive.Fallback> {
  content: string;
}

const AvatarFallbackColor = React.forwardRef<
  React.ElementRef<typeof AvatarPrimitive.Fallback>,
  AvatarFallbackColorProps
>(({ content, className, ...props }, ref) => {
  const colors = [
    "ui-tone-red",
    "ui-tone-yellow",
    "ui-tone-green",
    "ui-tone-blue",
    "ui-tone-cyan",
    "ui-tone-purple",
    "ui-tone-orange",
  ];

  const charCode = content.toUpperCase().charCodeAt(0);
  const colorIndex = Number.isNaN(charCode)
    ? 0
    : (((charCode - 65) % colors.length) + colors.length) % colors.length;

  return (
    <AvatarFallback
      ref={ref}
      className={cn("bg-[color:var(--ui-tint)]", colors[colorIndex], className)}
      {...props}
    >
      {content}
    </AvatarFallback>
  );
});
AvatarFallbackColor.displayName = AvatarPrimitive.Fallback.displayName;

export { Avatar, AvatarImage, AvatarFallback, AvatarFallbackColor };
