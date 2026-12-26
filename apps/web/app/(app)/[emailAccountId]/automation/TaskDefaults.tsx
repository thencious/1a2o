"use client";
import { useState } from "react";
import useSWR from "swr";
import { Plus, Trash2, ChevronUp, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Card } from "@/components/ui/card";
import {
  saveTaskRulesAction,
  getTodoPreferencesAction,
} from "@/utils/actions/todo";
import {
  defaultTaskPreferences,
  isTaskPreference,
  taskRuleList,
  type TaskRule,
} from "@/utils/todo/task-rules";
import { getActionErrorMessage } from "@/utils/error";
import { ActionName } from "@/components/RuleHelp";
import { field } from "./RuleDestination";

type Settings = { rules: TaskRule[]; revision: string };
async function load(url: string): Promise<Settings> {
  const result = await fetch(url, { cache: "no-store" });
  if (!result.ok) throw new Error("Could not load task settings.");
  const data: Settings = await result.json();
  return { ...data, rules: data.rules.filter(isTaskPreference) };
}
export function TaskDefaults() {
  const { data, error, mutate } = useSWR("/api/user/todo/rules", load);
  const [draft, setDraft] = useState<Settings>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const current = draft ?? data;
  if (error || !current)
    return (
      <p className="text-sm text-muted-foreground">
        {error ? "Could not load task settings." : "Loading task settings…"}
      </p>
    );
  const { rules, revision } = current;
  const edit = (rules: TaskRule[]) => {
    setDraft({ rules, revision });
    setMessage("");
  };
  const patch = (rule: TaskRule, changes: Partial<TaskRule>) =>
    edit(rules.map((r) => (r === rule ? { ...r, ...changes } : r)));
  const move = (index: number, by: number) => {
    const list = rules.slice();
    const target = index + by;
    [list[index], list[target]] = [list[target], list[index]];
    edit(list);
  };
  async function save() {
    setBusy(true);
    try {
      const parsed = taskRuleList.safeParse(rules);
      if (!parsed.success) throw new Error(parsed.error.issues[0].message);
      const result = await saveTaskRulesAction({
        rules: parsed.data,
        revision,
      });
      if (!result?.data) throw new Error(getActionErrorMessage(result ?? {}));
      await mutate(
        { revision: result.data.revision, rules: parsed.data },
        { revalidate: false },
      );
      setDraft(undefined);
      setMessage("Saved");
      if (typeof BroadcastChannel !== "undefined") {
        const updated = await getTodoPreferencesAction();
        if (updated?.data) {
          const channel = new BroadcastChannel("zenro-note-task-transfer");
          channel.postMessage({
            workspace: "task-preferences",
            preferences: updated.data,
          });
          channel.close();
        }
      }
    } catch (e) {
      setMessage(
        e instanceof Error ? e.message : "Could not save task settings.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="space-y-4 p-4 text-sm">
      <h3 className="font-semibold">Task analysis</h3>
      <div className="divide-y">
        {rules.map((rule, i) => {
          const text =
            rule.action === "instruction" || rule.action === "estimate";
          const custom = rule.action === "instruction";
          return (
            <div key={rule.id} className="space-y-2 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <Switch
                  disabled={busy}
                  aria-label={rule.name}
                  checked={rule.enabled}
                  onCheckedChange={(enabled) => patch(rule, { enabled })}
                />
                {custom ? (
                  <input
                    aria-label="Instruction name"
                    maxLength={100}
                    className={`${field} min-w-24 flex-1`}
                    value={rule.name}
                    onChange={(e) => patch(rule, { name: e.target.value })}
                  />
                ) : (
                  <ActionName
                    label={rule.name}
                    className="font-medium"
                    action={{ kind: `tasks.${rule.action}` }}
                  />
                )}
                {rule.action === "tomorrow" && (
                  <select
                    aria-label="Late-night cutoff"
                    className={`${field} ml-auto w-auto`}
                    value={rule.value}
                    onChange={(e) =>
                      patch(rule, { value: Number(e.target.value) })
                    }
                  >
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>
                        {String(h).padStart(2, "0")}:00
                      </option>
                    ))}
                  </select>
                )}
                {custom && (
                  <>
                    <Button
                      size="iconSm"
                      variant="ghost"
                      aria-label="Move instruction up"
                      disabled={i === 0 || busy}
                      onClick={() => move(i, -1)}
                    >
                      <ChevronUp className="size-4" />
                    </Button>
                    <Button
                      size="iconSm"
                      variant="ghost"
                      aria-label="Move instruction down"
                      disabled={i === rules.length - 1 || busy}
                      onClick={() => move(i, 1)}
                    >
                      <ChevronDown className="size-4" />
                    </Button>
                    <Button
                      size="iconSm"
                      variant="ghost"
                      aria-label="Remove instruction"
                      disabled={busy}
                      onClick={() => edit(rules.filter((r) => r !== rule))}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </>
                )}
              </div>
              {text ? (
                <textarea
                  aria-label={rule.name}
                  className={`${field} resize-y`}
                  maxLength={8000}
                  rows={3}
                  value={rule.condition}
                  onChange={(e) => patch(rule, { condition: e.target.value })}
                />
              ) : (
                <p className="text-muted-foreground">{rule.condition}</p>
              )}
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          Icon={Plus}
          disabled={busy}
          onClick={() =>
            edit([
              ...rules,
              {
                id: crypto.randomUUID(),
                name: "New instruction",
                action: "instruction",
                value: 0,
                condition: "",
                enabled: true,
              },
            ])
          }
        >
          Add instruction
        </Button>
        {defaultTaskPreferences()
          .filter(
            (r) =>
              r.action !== "instruction" &&
              !rules.some((t) => t.action === r.action),
          )
          .map((r) => (
            <Button
              key={r.id}
              size="sm"
              variant="ghost"
              onClick={() => edit([...rules, r])}
            >
              Restore {r.name}
            </Button>
          ))}
        <span role="status" className="ml-auto text-muted-foreground">
          {message}
        </span>
        {draft && (
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => {
              setDraft(undefined);
              setMessage("");
            }}
          >
            Cancel
          </Button>
        )}
        <Button size="sm" disabled={!draft || busy} onClick={save}>
          Save
        </Button>
      </div>
    </Card>
  );
}
