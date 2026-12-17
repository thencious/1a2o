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
            if (!agents && (value === "month" || value === "week"))
              setCalendar(value);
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
              <>
                <SelectItem value="month">Monthly</SelectItem>
                <SelectItem value="week">Weekly</SelectItem>
              </>
            )}
          </SelectContent>
        </Select>
      </ItemActions>
    </Item>
  );
}
