import { forwardRef } from "react";
import type { FieldError } from "react-hook-form";
import { cn } from "@/utils";
import { ErrorMessage, ExplainText, Label } from "@/components/Input";

interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  disabled?: boolean;
  error?: FieldError;
  explainText?: string;
  label?: string;
  name: string;
  options: Array<{ label: string; value: string | number }>;
  tooltipText?: string;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  (props, ref) => {
    const {
      label,
      tooltipText,
      options,
      explainText,
      error,
      className,
      ...selectProps
    } = props;

    return (
      <div>
        {label ? (
          <Label name={props.name} label={label} tooltipText={tooltipText} />
        ) : null}
        <select
          id={props.name}
          className={cn(
            "ui-field block h-9 w-full",
            label && "mt-1",
            className,
          )}
          aria-invalid={!!error || undefined}
          ref={ref}
          {...selectProps}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>

        {explainText ? <ExplainText>{explainText}</ExplainText> : null}
        {error?.message ? <ErrorMessage message={error?.message} /> : null}
      </div>
    );
  },
);

Select.displayName = "Select";
