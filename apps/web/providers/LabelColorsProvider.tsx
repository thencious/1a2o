"use client";

import { createContext, useContext, type ReactNode } from "react";
import useSWR from "swr";
import type { LabelColors } from "@/utils/automation/label-colors";

const empty: LabelColors = {};
const Colors = createContext<LabelColors>(empty);
export const labelColorsUrl =
  "/api/user/automation/workflows?view=label-colors";

// One subscription for the whole workspace, even with hundreds of visible chips.
export function LabelColorsProvider({
  children,
  initial,
}: {
  children: ReactNode;
  initial?: LabelColors;
}) {
  const { data } = useSWR<LabelColors>(labelColorsUrl, {
    fallbackData: initial,
    revalidateOnMount: !initial,
  });
  return <Colors.Provider value={data ?? empty}>{children}</Colors.Provider>;
}

export function useLabelColors() {
  return useContext(Colors);
}
