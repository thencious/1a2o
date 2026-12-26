"use client";

import { createContext } from "react";

// Picker menus render in a portal, outside the field's CSS ancestors.
export const PickerMenuClass = createContext<string | undefined>(undefined);
