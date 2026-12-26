"use client";
import { useState } from "react";
import { templateFields } from "@/utils/automation/operation-input";
import type { RuleAction } from "@/utils/automation/workspace";
import { field } from "./RuleDestination";

const sources = {
  "{text}": "Prompt result or original text",
  "{title}": "Title",
  "{argument}": "Text after the trigger",
  "{selection}": "Selected text",
  "{input}": "Input before running",
  "{sourceText}": "Original item text",
  "{result}": "Previous action result",
  "{result.text}": "Previous result · Text",
  "{result.title}": "Previous result · Title",
};

export function OutputField({
  action,
  hasPrevious,
  onChange,
}: {
  action: RuleAction;
  hasPrevious?: boolean;
  onChange: (a: RuleAction) => void;
}) {
  const content = action.text ?? "";
  const [editing, setEditing] = useState(false);
  const custom =
    editing ||
    !Object.hasOwn(sources, content) ||
    (!hasPrevious && content.startsWith("{result"));
  function change(text: string) {
    onChange({ ...action, text });
  }
  return (
    <div className="min-w-0 space-y-2">
      <select
        className={`${field} h-10 truncate`}
        aria-label="Output"
        value={custom ? "custom" : content}
        onChange={(e) => {
          const next = e.target.value;
          setEditing(next === "custom");
          if (next !== "custom") change(next);
        }}
      >
        {Object.entries(sources)
          .filter(([key]) => hasPrevious || !key.startsWith("{result"))
          .map(([token, name]) => (
            <option key={token} value={token}>
              {name}
            </option>
          ))}
        <option value="custom">Custom text and fields…</option>
      </select>
      {custom && (
        <>
          <textarea
            rows={2}
            className={`${field} resize-y`}
            aria-label="Custom output"
            maxLength={8000}
            required
            value={content}
            onChange={(e) => change(e.target.value)}
          />
          <InsertField
            hasPrevious={hasPrevious}
            onInsert={(token) => change(`${content}${token}`)}
          />
        </>
      )}
    </div>
  );
}

export function InsertField({
  hasPrevious,
  onInsert,
}: {
  onInsert: (token: string) => void;
  hasPrevious?: boolean;
}) {
  return (
    <details className="text-xs text-muted-foreground">
      <summary className="cursor-pointer">Insert a field</summary>
      <div className="mt-2 flex flex-wrap gap-1">
        {[
          ...templateFields,
          ...(hasPrevious ? ["result", "result.id", "steps.1.id"] : []),
        ].map((token) => (
          <button
            key={token}
            type="button"
            className="rounded border px-2 py-1 hover:bg-muted"
            onClick={() => onInsert(`{${token}}`)}
          >{`{${token}}`}</button>
        ))}
      </div>
    </details>
  );
}
