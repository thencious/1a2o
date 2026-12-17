"use client";

type Choice = { const: string; title?: string };
type Field = {
  type: string;
  title?: string;
  description?: string;
  enum?: string[];
  enumNames?: string[];
  oneOf?: Choice[];
  items?: { enum?: string[]; anyOf?: Choice[] };
  default?: string | number | boolean;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
};
export type Elicitation = {
  mode?: string;
  message?: string;
  url?: string;
  serverName?: string;
  requestedSchema?: { properties?: Record<string, Field>; required?: string[] };
};
export function CodexElicitation({
  params,
  answer,
  disabled,
}: {
  params: Elicitation;
  answer: (result: object) => void;
  disabled: boolean;
}) {
  const fields = Object.entries(params.requestedSchema?.properties ?? {});
  const urlMode = params.mode === "url";
  const supported = fields.every(
    ([, f]) =>
      ["string", "number", "integer", "boolean", "array"].includes(f.type) &&
      (f.type !== "array" || !!(f.items?.enum || f.items?.anyOf)),
  );
  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const entries: [string, unknown][] = [];
        for (const [key, f] of fields) {
          const value = data.get(key);
          if (f.type === "boolean") entries.push([key, value === "on"]);
          else if (f.type === "array") entries.push([key, data.getAll(key)]);
          else if (typeof value === "string" && value !== "")
            entries.push([
              key,
              ["integer", "number"].includes(f.type) ? Number(value) : value,
            ]);
        }
        answer({
          action: "accept",
          ...(urlMode ? {} : { content: Object.fromEntries(entries) }),
        });
      }}
    >
      <strong>{params.serverName}</strong>
      <p>{params.message}</p>
      {urlMode && params.url && /^https?:\/\//i.test(params.url) && (
        <a
          className="underline"
          target="_blank"
          rel="noopener noreferrer"
          href={params.url}
        >
          Open request
        </a>
      )}
      {supported ? (
        fields.map(([key, f]) => {
          const options =
            f.oneOf ??
            f.items?.anyOf ??
            (f.enum ?? f.items?.enum)?.map((v, i) => ({
              const: v,
              title: f.enumNames?.[i] ?? v,
            }));
          const required = params.requestedSchema?.required?.includes(key);
          return (
            <label key={key} className="block">
              <span>{f.title || key}</span>
              {f.description && (
                <span className="block text-muted-foreground">
                  {f.description}
                </span>
              )}
              {options ? (
                <select
                  className="block max-w-full rounded border bg-background p-1"
                  multiple={f.type === "array"}
                  required={required}
                  name={key}
                >
                  {!required && f.type !== "array" && <option value="" />}
                  {options.map((o) => (
                    <option key={o.const} value={o.const}>
                      {o.title || o.const}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  className="block rounded border bg-background p-1"
                  name={key}
                  type={
                    f.type === "boolean"
                      ? "checkbox"
                      : f.type === "string"
                        ? "text"
                        : "number"
                  }
                  required={f.type !== "boolean" && required}
                  defaultChecked={f.default === true}
                  defaultValue={
                    typeof f.default === "string" ||
                    typeof f.default === "number"
                      ? f.default
                      : undefined
                  }
                  min={f.minimum}
                  max={f.maximum}
                  step={f.type === "integer" ? 1 : "any"}
                  minLength={f.minLength}
                  maxLength={f.maxLength}
                />
              )}
            </label>
          );
        })
      ) : (
        <p>Open the terminal to complete this form.</p>
      )}
      <div className="flex gap-3">
        {supported && (
          <button type="submit" disabled={disabled}>
            {urlMode ? "Done" : "Submit"}
          </button>
        )}
        <button
          type="button"
          disabled={disabled}
          onClick={() => answer({ action: "decline" })}
        >
          Decline
        </button>
      </div>
    </form>
  );
}
