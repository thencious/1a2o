export const panelNames = {
  mail: "Mail",
  messages: "Messages",
  calendars: "Calendar",
  todo: "Tasks",
  agents: "Agents",
  notes: "Note",
};

export type PanelId = keyof typeof panelNames;
export const allPanels = Object.keys(panelNames) as PanelId[];
export type PanelSizes = Record<string, number>;
export type HomeLayout = {
  order: PanelId[];
  hidden: PanelId[];
  sizes: PanelSizes;
};

export function readLayout(raw: string | null): HomeLayout {
  let saved: Partial<HomeLayout> = {};
  try {
    saved = JSON.parse(raw ?? "{}") ?? {};
  } catch {}
  const known = (ids?: PanelId[]) =>
    Array.isArray(ids) ? ids.filter((id) => allPanels.includes(id)) : [];
  const sizes = Object.fromEntries(
    Object.entries(saved.sizes ?? {}).filter(([key, value]) => {
      if (!Number.isFinite(value)) return false;
      if (key.startsWith("stack:"))
        return allPanels.some((id) => key === `stack:${id}`) && value > 0;
      return (
        /^(wide|medium):[2-6]:(x|y[0-2]):[01]$/.test(key) &&
        value > 0 &&
        value < 1
      );
    }),
  );
  return {
    order: [...new Set([...known(saved.order), ...allPanels])],
    hidden: [...new Set(known(saved.hidden))],
    sizes,
  };
}

export function swapPanels(
  layout: HomeLayout,
  from: PanelId,
  to: PanelId,
): HomeLayout {
  if (from === to || layout.hidden.includes(from) || layout.hidden.includes(to))
    return layout;
  return {
    ...layout,
    order: layout.order.map((id) => (id === from ? to : id === to ? from : id)),
  };
}

export function togglePanel(layout: HomeLayout, id: PanelId): HomeLayout {
  return {
    ...layout,
    hidden: layout.hidden.includes(id)
      ? layout.hidden.filter((panel) => panel !== id)
      : [...layout.hidden, id],
  };
}
