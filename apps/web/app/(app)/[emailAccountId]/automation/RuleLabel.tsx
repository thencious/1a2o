"use client";
import { useState } from "react";
import useSWR from "swr";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/Combobox";
import {
  defaultRules,
  type LocalRule,
  type RuleDomain,
} from "@/utils/automation/local-rules";

export function RuleLabel({
  domain,
  value,
  onChange,
}: {
  domain: RuleDomain;
  value?: string;
  onChange: (value: string) => void;
}) {
  const [labelSearch, setLabelSearch] = useState("");
  const { data } = useSWR<{ rules: LocalRule[]; labels?: string[] }>(
    `/api/user/automation?domain=${domain}`,
  );
  const labels = [...defaultRules(domain), ...(data?.rules ?? [])].flatMap(
    (r) => (r.action === "label" && r.label ? [r.label] : []),
  );
  return (
    <Combobox
      options={[
        ...new Set([
          ...labels,
          ...(data?.labels ?? []),
          ...(value ? [value] : []),
        ]),
      ].map((label) => ({
        value: label,
        label,
      }))}
      value={value ?? ""}
      onChangeValue={(label) => onChange(label)}
      search={labelSearch}
      onSearch={setLabelSearch}
      loading={false}
      placeholder="Select a label"
      emptyText={
        <div>
          No labels
          {labelSearch.trim() && (
            <Button
              className="mt-2"
              type="button"
              variant="outline"
              onClick={() => {
                onChange(labelSearch.trim().slice(0, 60));
                setLabelSearch("");
              }}
            >{`Create "${labelSearch.trim()}" label`}</Button>
          )}
        </div>
      }
    />
  );
}
