"use client";

import { format } from "date-fns/format";
import { CalendarIcon } from "lucide-react";
import { cn } from "@/utils";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PickerContent,
  PopoverTrigger,
} from "@/components/ui/popover";

export function SetDateDropdown({
  onChange,
  value,
  placeholder,
  disabled,
}: {
  onChange: (date?: Date) => void;
  value?: Date;
  placeholder?: string;
  disabled?: boolean;
}) {
  return (
    <Popover modal={true}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          className={cn(
            "w-full pl-3 text-left font-normal",
            !value && "text-muted-foreground",
          )}
          disabled={disabled}
        >
          {value ? (
            format(value, "PPP")
          ) : (
            <span>{placeholder || "Set a date"}</span>
          )}
          <CalendarIcon className="ml-auto h-4 w-4 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PickerContent
        className="h-auto w-auto overflow-y-auto overscroll-contain"
        align="start"
      >
        <Calendar
          mode="single"
          fixedWeeks
          captionLayout="dropdown-buttons"
          fromYear={2000}
          toDate={new Date()}
          selected={value}
          onSelect={onChange}
          disabled={(date) =>
            date > new Date() || date < new Date("1900-01-01")
          }
          initialFocus
        />
      </PickerContent>
    </Popover>
  );
}
