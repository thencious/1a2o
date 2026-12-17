import type { PostHog } from "posthog-js";
import type { ReactNode } from "react";

// Selected at build time when analytics is unconfigured. Never initialize
// tracking, queue captures, or leave feature flags waiting for a response.
const inactive = {
  __loaded: false,
  capture: () => undefined,
  has_opted_out_capturing: () => true,
  getEarlyAccessFeatures: (receive) => receive([]),
  updateEarlyAccessFeatureEnrollment: () => {},
} satisfies Pick<
  PostHog,
  | "__loaded"
  | "capture"
  | "has_opted_out_capturing"
  | "getEarlyAccessFeatures"
  | "updateEarlyAccessFeatureEnrollment"
>;

export default inactive;
export const usePostHog = () => inactive;
export const useActiveFeatureFlags = () => undefined;
export const useFeatureFlagEnabled = () => undefined;
export const PostHogProvider = ({ children }: { children: ReactNode }) =>
  children;
