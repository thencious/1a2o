import { useId, useState } from "react";
import { createRoot } from "react-dom/client";
import { PlusIcon, RefreshCwIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { LabelChip } from "@/components/workspace/LabelChip";
import { ViewSwitcher } from "@/components/workspace/ViewSwitcher";

const views = ["Day", "Week", "Month"].map((value) => ({
  value,
  label: value,
}));

// A visual reference assembled from the app's actual controls. This stays out
// of the application bundle and never needs account data.
function WorkspaceControls() {
  const allDayId = useId();
  const remindersId = useId();
  const repeatId = useId();
  const titleId = useId();
  const locationId = useId();
  const guestEmailId = useId();
  const notesId = useId();
  const [view, setView] = useState("Week");
  return (
    <main className="workspace-root mx-auto max-w-3xl space-y-4 p-6">
      <h1 className="ui-title">Workspace controls</h1>
      <Card className="space-y-4 p-4">
        <h2 className="text-base font-semibold">Actions</h2>
        <div className="flex flex-wrap items-center gap-3">
          <Button Icon={PlusIcon}>New event</Button>
          <Button variant="outline">Cancel</Button>
          <Button variant="secondary">Preview</Button>
          <Button
            variant="ghost"
            size="iconSm"
            Icon={RefreshCwIcon}
            aria-label="Refresh"
          />
          <Button variant="destructiveSoft">Remove</Button>
          <Button disabled>Save</Button>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <ViewSwitcher
            label="Calendar view"
            options={views}
            value={view}
            onChange={setView}
          />
          <label htmlFor={allDayId} className="flex items-center gap-2">
            <Checkbox id={allDayId} defaultChecked />
            All day
          </label>
          <label htmlFor={remindersId} className="flex items-center gap-2">
            <Switch id={remindersId} defaultChecked />
            Reminders
          </label>
          <label htmlFor={repeatId} className="flex items-center gap-2">
            <Switch id={repeatId} />
            Repeat
          </label>
        </div>
      </Card>
      <Card className="space-y-3 p-4">
        <h2 className="text-base font-semibold">Fields</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label htmlFor={titleId} className="grid gap-1.5">
            Title
            <Input id={titleId} defaultValue="Design review" />
          </label>
          <div className="grid gap-1.5">
            Calendar
            <Select defaultValue="studio">
              <SelectTrigger aria-label="Calendar">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="studio">Studio</SelectItem>
                <SelectItem value="personal">Personal</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <label htmlFor={locationId} className="grid gap-1.5">
            Location
            <Input id={locationId} placeholder="Add location" />
          </label>
          <label htmlFor={guestEmailId} className="grid gap-1.5">
            Guest email
            <Input
              id={guestEmailId}
              aria-invalid="true"
              defaultValue="morgan@"
            />
          </label>
        </div>
        <label htmlFor={notesId} className="grid gap-1.5">
          Notes
          <Textarea id={notesId} placeholder="Add a description" />
        </label>
      </Card>
      <Card className="space-y-3 p-4">
        <h2 className="text-base font-semibold">Status and labels</h2>
        <div className="flex flex-wrap gap-2">
          <Badge variant="success">Connected</Badge>
          <Badge variant="warning">Waiting</Badge>
          <Badge variant="info">Syncing</Badge>
          <Badge variant="red">Disconnected</Badge>
        </div>
        <div className="flex flex-wrap gap-2">
          {[
            "To Reply",
            "Newsletter",
            "Notification",
            "Marketing",
            "Cold Email",
          ].map((name) => (
            <LabelChip key={name} name={name} />
          ))}
        </div>
      </Card>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<WorkspaceControls />);
