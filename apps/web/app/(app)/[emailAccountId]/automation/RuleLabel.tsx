"use client";

import { useId } from "react";
import useSWR from "swr";
import { SuggestionInput } from "@/components/SuggestionInput";
import { defaultRules, type LocalRule } from "@/utils/automation/local-rules";
import { labelKey, type LabelDomain } from "@/utils/automation/rule-labels";
import {
  builtInTone,
  chipColorForLabel,
  labelColorId,
  type LabelColor,
  type LabelColors,
} from "@/utils/automation/label-colors";
import { LabelColorPicker } from "./LabelColorPicker";
import { useMailTargetOptions } from "./MailActionFields";
import { field } from "./RuleDestination";

export type LabelEditorColors = {
  preview: LabelColors;
  automatic: ReadonlySet<string>;
  change: (id: string, color: LabelColor | null) => void;
};

export function RuleLabel({
  domain,
  account,
  value = "",
  onChange,
  colors,
}: {
  domain: LabelDomain;
  account?: string;
  value?: string;
  onChange: (value: string) => void;
  colors?: LabelEditorColors;
}) {
  const input = useId();
  const { data: mail } = useMailTargetOptions(
    domain === "mail" ? account : undefined,
    "labels",
  );
  const { data } = useSWR<{ rules: LocalRule[]; labels?: string[] }>(
    domain === "mail" ? null : `/api/user/automation?domain=${domain}`,
  );
  const labels =
    domain === "mail"
      ? (mail ?? []).map((item) => item.title)
      : [
          ...[...defaultRules(domain), ...(data?.rules ?? [])].flatMap(
            (rule) =>
              rule.action === "label" && rule.label ? [rule.label] : [],
          ),
          ...(data?.labels ?? []),
        ];
  const names = new Map(labels.map((name) => [labelKey(name), name]));
  const id = labelColorId(domain, value);
  const key = labelKey(value);
  const existing = names.has(key);
  const provider = mail?.find((item) => labelKey(item.title) === key);
  const background =
    provider && "color" in provider ? provider.color : undefined;
  const fallback =
    builtInTone(domain, value) ??
    (typeof background === "string" && /^#[a-f0-9]{6}$/i.test(background)
      ? (background as LabelColor)
      : chipColorForLabel(value, domain));
  const assigned =
    colors?.automatic.has(id) && existing ? undefined : colors?.preview[id];
  return (
    <div className="flex min-w-0 items-start gap-2 text-sm font-medium">
      {existing && <input type="hidden" name="existing-label" value={id} />}
      <div className="min-w-0 flex-1 space-y-1">
        <label className="block" htmlFor={input}>
          Label
        </label>
        <SuggestionInput
          id={input}
          required
          aria-label="Label"
          className={`${field} pr-9`}
          maxLength={domain === "mail" ? 250 : 60}
          options={[...names.values()].map((id) => ({ id }))}
          value={value}
          placeholder="Choose or create a label"
          createOption={(text) => text.trim()}
          onValueChange={onChange}
        />
      </div>
      {colors && (
        <LabelColorPicker
          domain={domain}
          name={value.trim()}
          value={assigned ?? fallback}
          canReset={!!assigned && !colors.automatic.has(id)}
          onChange={(color) => colors.change(id, color)}
        />
      )}
    </div>
  );
}
