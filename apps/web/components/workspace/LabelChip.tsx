"use client";

import Link from "next/link";
import type { CSSProperties } from "react";
import { XIcon } from "lucide-react";
import type { EmailLabel } from "@/providers/email-label-types";
import { cn } from "@/utils";
import { useLabelColors } from "@/providers/LabelColorsProvider";
import {
  builtInTone,
  chipColorForLabel,
  labelColorId,
  labelTones,
  type LabelColor,
} from "@/utils/automation/label-colors";
import type { LabelDomain } from "@/utils/automation/rule-labels";

export type LabelChipProps = {
  name: string;
  domain?: LabelDomain;
  tone?: LabelColor;
  /** The color assigned by Gmail or Outlook. */
  color?: EmailLabel["color"];
  /** Interactive: the chip navigates to that label's view. */
  href?: string;
  /** Interactive: reveals a `×` on hover that removes the label. */
  onRemove?: () => void;
  className?: string;
};

export function LabelChip({
  name,
  domain = "mail",
  color,
  tone,
  href,
  onRemove,
  className,
}: LabelChipProps) {
  const saved = useLabelColors()[labelColorId(domain, name)];
  const selected = tone ?? saved;
  const providerStyle =
    selected || domain !== "mail" ? undefined : labelColorStyle(name, color);
  const ink = selected ?? chipColorForLabel(name, domain);
  const custom = isCustomLabelColor(ink)
    ? ({ "--label-accent": ink } as CSSProperties)
    : undefined;

  return (
    <span
      className={cn(
        "group/chip relative isolate inline-flex min-w-0 max-w-full items-center gap-0.5 whitespace-nowrap rounded-md border border-transparent px-1.5 py-px text-xs leading-4 before:pointer-events-none before:absolute before:inset-y-0 before:left-0 before:-z-10 before:rounded-md before:border before:transition-[right] before:content-['']",
        providerStyle
          ? "text-[var(--mail-label-text-color)] before:border-[var(--mail-label-background-color)] before:bg-[var(--mail-label-background-color)]"
          : [
              "ui-label-chip",
              isCustomLabelColor(ink) ? "ui-tone-custom" : labelTones[ink],
            ],
        onRemove
          ? "before:right-3 hover:before:right-0 focus-within:before:right-0"
          : "before:right-0",
        className,
      )}
      style={providerStyle ?? custom}
    >
      {href ? (
        <Link className="min-w-0 truncate hover:underline" href={href}>
          {name}
        </Link>
      ) : (
        <span className="min-w-0 truncate">{name}</span>
      )}
      {onRemove ? (
        <button
          aria-label={`Remove ${name} label`}
          className="pointer-events-none -mr-0.5 shrink-0 rounded-sm opacity-0 transition-opacity focus-visible:pointer-events-auto focus-visible:opacity-100 group-hover/chip:pointer-events-auto group-hover/chip:opacity-100"
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onRemove();
          }}
          type="button"
        >
          <XIcon className="size-3" />
        </button>
      ) : null}
    </span>
  );
}

export function LabelSwatch({
  color,
  className,
}: {
  color: LabelColor;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-block size-3 shrink-0 rounded-full bg-current",
        !isCustomLabelColor(color) && labelTones[color],
        className,
      )}
      style={isCustomLabelColor(color) ? { backgroundColor: color } : undefined}
    />
  );
}

export function isCustomLabelColor(color: LabelColor): color is `#${string}` {
  return color.startsWith("#");
}

type LabelChipStyle = CSSProperties & {
  "--mail-label-background-color": string;
  "--mail-label-text-color": string;
};

export function labelColorStyle(name: string, color: EmailLabel["color"]) {
  if (builtInTone("mail", name)) return;
  return providerColorStyle(color);
}

function providerColorStyle(
  color: EmailLabel["color"],
): LabelChipStyle | undefined {
  if (!color?.backgroundColor) return;

  const textColor =
    color.textColor || contrastingTextColor(color.backgroundColor);
  if (!textColor) return;

  return {
    "--mail-label-background-color": color.backgroundColor,
    "--mail-label-text-color": textColor,
  };
}

export function contrastingTextColor(backgroundColor: string) {
  const hex = backgroundColor.trim();
  if (!/^#[\da-f]{6}$/i.test(hex)) return;

  const red = linearColorChannel(hex.slice(1, 3));
  const green = linearColorChannel(hex.slice(3, 5));
  const blue = linearColorChannel(hex.slice(5, 7));
  const luminance = red * 0.2126 + green * 0.7152 + blue * 0.0722;
  const blackContrast = (luminance + 0.05) / 0.05;
  const whiteContrast = 1.05 / (luminance + 0.05);

  return blackContrast >= whiteContrast ? "#000000" : "#ffffff";
}

function linearColorChannel(hex: string) {
  const channel = Number.parseInt(hex, 16) / 255;
  return channel <= 0.040_45
    ? channel / 12.92
    : ((channel + 0.055) / 1.055) ** 2.4;
}
