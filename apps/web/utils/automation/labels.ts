// Cached rows from earlier versions only have the first label.
export function itemLabels(item: {
  ruleLabels?: string[];
  ruleLabel?: string | null;
}) {
  return item.ruleLabels ?? (item.ruleLabel ? [item.ruleLabel] : []);
}
