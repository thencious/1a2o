import type React from "react";
import type { HTMLInputTypeAttribute } from "react";
import type { FieldError } from "react-hook-form";
import { MinusCircleIcon, PlusCircleIcon } from "lucide-react";
import TextareaAutosize from "react-textarea-autosize";
import { cn } from "@/utils";
import { TooltipExplanation } from "@/components/TooltipExplanation";

export interface InputProps {
  as?: React.ElementType;
  autosizeTextarea?: boolean;
  className?: string;
  disabled?: boolean;
  error?: FieldError;
  explainText?: string;
  label?: string;
  labelComponent?: React.ReactNode;
  leftText?: string;
  max?: number;
  maxRows?: number;
  min?: number;
  name: string;
  onClickAdd?: () => void;
  onClickRemove?: () => void;
  placeholder?: string;
  // biome-ignore lint/suspicious/noExplicitAny: existing loose external shape
  registerProps?: any; // TODO
  rightText?: string;
  rows?: number;
  step?: number;
  tooltipText?: string;
  type: HTMLInputTypeAttribute;
}

export const Input = (props: InputProps) => {
  const Component = props.autosizeTextarea
    ? TextareaAutosize
    : props.as || "input";

  const errorMessage = getErrorMessage(props.error?.type, props.error?.message);

  const inputProps = {
    type: props.type,
    name: props.name,
    id: props.name,
    placeholder: props.placeholder,
    "aria-invalid": errorMessage ? true : undefined,
    ...(props.autosizeTextarea
      ? {
          minRows: props.rows,
          maxRows: props.maxRows,
        }
      : {
          rows: props.rows,
        }),
    min: props.min,
    max: props.max,
    step: props.step,
    disabled: props.disabled,
    ...props.registerProps,
  };

  return (
    <div>
      {props.labelComponent ? (
        props.labelComponent
      ) : props.label ? (
        <Label
          name={props.name}
          label={props.label}
          tooltipText={props.tooltipText}
        />
      ) : null}

      <div className={cn(props.label || props.labelComponent ? "mt-1" : "")}>
        <div className="flex">
          {props.leftText ? (
            <div className="flex-1">
              <InputWithLeftFixedText
                inputProps={inputProps}
                leftText={props.leftText}
                className={props.className}
              />
            </div>
          ) : props.rightText ? (
            <InputWithRightFixedText
              inputProps={inputProps}
              rightText={props.rightText}
              className={props.className}
            />
          ) : (
            <Component
              {...inputProps}
              className={cn("ui-field block w-full flex-1", props.className)}
            />
          )}

          <AddRemoveButtons
            onClickAdd={props.onClickAdd}
            onClickRemove={props.onClickRemove}
          />
        </div>

        {props.explainText ? (
          <ExplainText>{props.explainText}</ExplainText>
        ) : null}
        {errorMessage ? <ErrorMessage message={errorMessage} /> : null}
      </div>
    </div>
  );
};

type LabelProps = Pick<InputProps, "name" | "label" | "tooltipText">;

export const Label = (props: LabelProps) => (
  <label
    htmlFor={props.name}
    className="block text-sm font-medium text-foreground"
  >
    {props.tooltipText ? (
      <span className="flex items-center space-x-1">
        <span>{props.label}</span>
        <TooltipExplanation text={props.tooltipText} />
      </span>
    ) : (
      props.label
    )}
  </label>
);

export const ExplainText = (props: { children: React.ReactNode }) => (
  <div className="mt-1 text-sm leading-snug text-muted-foreground">
    {props.children}
  </div>
);

export const ErrorMessage = (props: { message: string }) => (
  <div className="mt-0.5 text-sm text-destructive">{props.message}</div>
);

const InputWithLeftFixedText = (props: {
  leftText: string;
  // biome-ignore lint/suspicious/noExplicitAny: existing loose external shape
  inputProps: any;
  className?: string;
}) => (
  <div className="flex rounded-md">
    <span className="inline-flex max-w-[150px] flex-shrink items-center rounded-l-md border border-r-0 border-input bg-muted px-3 text-muted-foreground sm:max-w-full sm:text-sm">
      {props.leftText}
    </span>
    <input
      {...props.inputProps}
      className={cn(
        "ui-field block w-[120px] flex-1 rounded-l-none sm:w-full sm:min-w-[150px] sm:max-w-full",
        props.className,
      )}
    />
  </div>
);

const InputWithRightFixedText = (props: {
  rightText: string;
  // biome-ignore lint/suspicious/noExplicitAny: existing loose external shape
  inputProps: any;
  className?: string;
}) => (
  <div className="flex rounded-md">
    <input
      {...props.inputProps}
      className={cn(
        "ui-field block w-full flex-1 rounded-r-none",
        props.className,
      )}
    />
    <span className="inline-flex items-center rounded-r-md border border-l-0 border-input bg-muted px-3 text-muted-foreground sm:text-sm">
      {props.rightText}
    </span>
  </div>
);

export const AddRemoveButtons = (props: {
  onClickAdd?: () => void;
  onClickRemove?: () => void;
}) => {
  if (!props.onClickAdd && !props.onClickRemove) return null;

  return (
    <div className="ml-2 flex space-x-2">
      {props.onClickAdd && (
        <button
          type="button"
          className="text-muted-foreground hover:text-foreground"
          onClick={props.onClickAdd}
        >
          <PlusCircleIcon className="h-6 w-6" />
        </button>
      )}
      {props.onClickRemove && (
        <button
          type="button"
          className="text-muted-foreground hover:text-foreground"
          onClick={props.onClickRemove}
        >
          <MinusCircleIcon className="h-6 w-6" />
        </button>
      )}
    </div>
  );
};

export function LabelWithRightButton(
  props: LabelProps & { rightButton: { text: string; onClick: () => void } },
) {
  return (
    <div className="flex justify-between">
      <Label {...props} />
      <button
        type="button"
        className="cursor-pointer text-sm text-primary hover:underline"
        onClick={props.rightButton.onClick}
      >
        {props.rightButton.text}
      </button>
    </div>
  );
}

function getErrorMessage(
  errorType?: FieldError["type"],
  errorMessage?: FieldError["message"],
) {
  if (errorType === "required") return "This field is required";
  if (errorType === "minLength") return "This field is too short";
  if (errorType === "maxLength") return "This field is too long";

  return errorMessage;
}
