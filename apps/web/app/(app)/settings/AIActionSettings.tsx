"use client";
import { useState } from "react";
import { SuggestionInput } from "@/components/SuggestionInput";
import useSWR from "swr";
import Link from "next/link";
import type { ChatGPTStatus } from "@/app/api/user/chatgpt/route";
import {
  actionGroups,
  type ActionGroup,
  type ActionRoute,
} from "@/utils/ai-routing/catalog";

type Options = { routes: Record<string, ActionRoute>; agents: boolean };
type Model = { id: string; name: string };
type RouteChoice =
  | ActionRoute
  | { provider: "openai-audio"; model?: undefined };
type Target = { action: string } | { section: ActionGroup };
async function load<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Could not load options.");
  return response.json();
}
const endpoint = "/api/user/ai-actions";
const inputStyle =
  "min-h-8 max-w-full rounded-md border border-border bg-background px-2 text-sm";
export function AIActionSettings() {
  const { data, error, mutate } = useSWR(endpoint, load<Options>);
  const [filter, setFilter] = useState("");
  const [needModels, setNeedModels] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sectionVersions, setSectionVersions] = useState<
    Partial<Record<ActionGroup, number>>
  >({});
  const { data: catalog } = useSWR(
    needModels ? "https://openrouter.ai/api/v1/models" : null,
    load<{ data: Model[] }>,
    { revalidateOnFocus: false },
  );
  const { data: gpt } = useSWR("/api/user/chatgpt", load<ChatGPTStatus>);
  async function save(target: Target, route: RouteChoice) {
    setSaving(true);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...target, route }),
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || "Could not save this selection.");
      await mutate(
        (current) =>
          current && {
            ...current,
            routes: { ...current.routes, ...result.routes },
          },
        { revalidate: false },
      );
      if ("section" in target) {
        const section = target.section;
        setSectionVersions((current) => ({
          ...current,
          [section]: (current[section] ?? 0) + 1,
        }));
      }
    } finally {
      setSaving(false);
    }
  }
  const controls = {
    agents: data?.agents ?? false,
    disabled: saving,
    gpt,
    models: catalog?.data ?? [],
    loadModels: () => setNeedModels(true),
  };
  return (
    <section className="space-y-10">
      <header className="space-y-2">
        <h2 className="font-semibold">AI actions</h2>
        <p className="text-sm text-muted-foreground">
          Choose which AI handles each action. A selected OpenRouter model can
          spend credits. Agents opens a new panel for each model request. Voice
          actions use audio providers and require a configured API key.
        </p>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <input
            className={inputStyle}
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Find an AI action"
            aria-label="Find an AI action"
          />
          <Link className="text-sm underline" href="/settings?section=chat">
            {gpt?.connected ? "Manage ChatGPT account" : "Sign in to ChatGPT"}
          </Link>
        </div>
      </header>
      {!data && (
        <p role="status">
          {error ? "Could not load AI settings." : "Loading AI settings…"}
        </p>
      )}
      {data &&
        (Object.keys(actionGroups) as ActionGroup[]).map((group) => {
          const entries = actionGroups[group];
          const voice = group === "Voice";
          const rows = Object.entries(entries).filter(([key, label]) =>
            `${group} ${key} ${label}`
              .toLowerCase()
              .includes(filter.trim().toLowerCase()),
          );
          return (
            rows.length > 0 && (
              <section key={group}>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">{group}</h3>
                  <RouteControls
                    {...controls}
                    section
                    voice={voice}
                    label={`${group} section`}
                    save={(route) => save({ section: group }, route)}
                  />
                </div>
                <div className="divide-y divide-border rounded-lg border bg-card px-3">
                  {rows.map(([key, label]) => (
                    <div
                      key={key}
                      className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-3"
                    >
                      <span className="text-sm font-medium">{label}</span>
                      <RouteControls
                        {...controls}
                        key={sectionVersions[group] ?? 0}
                        voice={voice}
                        dictation={key === "Voice dictation"}
                        label={label}
                        route={data.routes[key]}
                        save={(route) => save({ action: key }, route)}
                      />
                    </div>
                  ))}
                </div>
              </section>
            )
          );
        })}
    </section>
  );
}
function RouteControls({
  section = false,
  disabled,
  voice,
  dictation,
  label,
  route,
  agents,
  gpt,
  models,
  loadModels,
  save,
}: {
  section?: boolean;
  disabled: boolean;
  voice: boolean;
  dictation?: boolean;
  label: string;
  route?: ActionRoute;
  agents: boolean;
  gpt?: ChatGPTStatus;
  models: Model[];
  loadModels: () => void;
  save: (route: RouteChoice) => Promise<void>;
}) {
  const [draft, setDraft] = useState<RouteChoice | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const choice = draft ?? route;
  async function apply(next: RouteChoice) {
    setDraft(next);
    setBusy(true);
    setError("");
    try {
      await save(next);
      setDraft(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex max-w-full flex-wrap items-center gap-2">
      <select
        disabled={busy || disabled}
        className={inputStyle}
        aria-label={`${label} provider`}
        value={choice?.provider ?? ""}
        onChange={(e) => {
          const provider = e.target.value as ActionRoute["provider"];
          if (section && provider === "openai-audio") {
            apply({ provider });
          } else if (provider === "openai-audio" || provider === "groq-audio") {
            setDraft({ provider, model: "" });
            setError("");
          } else if (provider === "openrouter") {
            loadModels();
            setDraft({ provider, model: "" });
            setError("");
          } else if (provider === "chatgpt") {
            setDraft({ provider, model: gpt?.model ?? "" });
            setError("");
          } else apply({ provider });
        }}
      >
        {!choice && (
          <option value="" disabled>
            {section ? "Set section provider" : "Choose provider"}
          </option>
        )}
        {voice ? (
          <>
            <option value="off">Off</option>
            <option value="openai-audio">OpenAI audio</option>
            {dictation && <option value="groq-audio">Groq audio</option>}
          </>
        ) : (
          <>
            <option value="free">OpenRouter Free</option>
            <option value="openrouter">OpenRouter model</option>
            <option value="chatgpt" disabled={!gpt?.connected}>
              ChatGPT model
            </option>
            <option value="agents" disabled={!agents}>
              Agents
            </option>
          </>
        )}
      </select>
      {choice?.provider === "openrouter" && (
        <SuggestionInput
          aria-label={`${label} OpenRouter model`}
          className={`${inputStyle} w-52`}
          options={models}
          onFocus={loadModels}
          placeholder="Search or enter model ID"
          disabled={busy || disabled}
          value={choice.model}
          onValueChange={(model) => setDraft({ provider: "openrouter", model })}
        />
      )}
      {choice?.provider === "chatgpt" && (
        <select
          aria-label={`${label} ChatGPT model`}
          className={inputStyle}
          disabled={busy || disabled}
          value={choice.model}
          onChange={(e) =>
            setDraft({ provider: "chatgpt", model: e.target.value })
          }
        >
          {gpt?.models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      )}
      {!section &&
        (choice?.provider === "openai-audio" ||
          choice?.provider === "groq-audio") && (
          <input
            className={`${inputStyle} w-52`}
            aria-label={`${label} audio model`}
            placeholder="Enter audio model ID"
            disabled={busy || disabled}
            value={choice.model ?? ""}
            onChange={(e) => setDraft({ ...choice, model: e.target.value })}
          />
        )}
      {(draft || (choice && "model" in choice)) && (
        <button
          type="button"
          className={`${inputStyle} disabled:opacity-50`}
          disabled={
            !draft ||
            busy ||
            disabled ||
            ("model" in draft && !draft.model?.trim())
          }
          onClick={() => draft && apply(draft)}
        >
          {busy ? "Saving…" : section ? "Apply to section" : "Save"}
        </button>
      )}
      {error && (
        <span className="w-full text-sm text-destructive" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
