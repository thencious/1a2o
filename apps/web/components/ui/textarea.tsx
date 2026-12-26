"use client";

import * as React from "react";
import TextareaAutosize from "react-textarea-autosize";

import { cn } from "@/utils";

const textareaStyles = "ui-field flex w-full";

const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.ComponentProps<"textarea">
>(({ className, ...props }, ref) => (
  <textarea
    className={cn(textareaStyles, "min-h-[80px]", className)}
    ref={ref}
    {...props}
  />
));
Textarea.displayName = "Textarea";

const AutosizeTextarea = React.forwardRef<
  HTMLTextAreaElement,
  React.ComponentPropsWithoutRef<typeof TextareaAutosize>
>(({ className, ...props }, ref) => (
  <TextareaAutosize
    ref={ref}
    className={cn(textareaStyles, className)}
    {...props}
  />
));
AutosizeTextarea.displayName = "AutosizeTextarea";

export { Textarea, AutosizeTextarea };
