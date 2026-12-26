"use client";

import {
  Item,
  ItemContent,
  ItemTitle,
  ItemActions,
} from "@/components/ui/item";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  calendarViews,
  useDefaultAgentEditor,
  useDefaultCalendarView,
} from "@/hooks/useWorkspaceViewDefaults";

export function WorkspaceViewSetting({
  section,
}: {
  section: "agents" | "calendars";
}) {
  const [editor, setEditor] = useDefaultAgentEditor();
  const [calendar, setCalendar] = useDefaultCalendarView();
  const agents = section === "agents";
  const label = agents ? "Default agent editor" : "Default calendar view";
  return (
    <Item size="sm">
      <ItemContent>
        <ItemTitle>{label}</ItemTitle>
      </ItemContent>
      <ItemActions>
        <Select
          value={agents ? editor : calendar}
          onValueChange={(value) => {
            if (agents && (value === "cli" || value === "chat"))
              setEditor(value);
            if (!agents) {
              const view = calendarViews.find((item) => item.value === value);
              if (view) setCalendar(view.value);
            }
          }}
        >
          <SelectTrigger aria-label={label}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {agents ? (
              <>
                <SelectItem value="cli">CLI editor</SelectItem>
                <SelectItem value="chat">Chat editor</SelectItem>
              </>
            ) : (
              calendarViews.map(({ value, frequency }) => (
                <SelectItem key={value} value={value}>
                  {frequency}
                </SelectItem>
              ))
            )}
          </SelectContent>
        </Select>
      </ItemActions>
    </Item>
  );
}
