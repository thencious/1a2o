import type { Coverage } from "@inboxzero/mail-core/queries";

export function isMetadataCoverageComplete(coverage: Coverage[]) {
  return (
    coverage.length > 0 &&
    coverage.every((item) => item.metadata === "complete")
  );
}
