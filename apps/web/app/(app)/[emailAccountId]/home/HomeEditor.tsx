import { lazy, Suspense } from "react";
import type { HomeItem } from "../todo/TodoWorkspace";
import { DetailHeader, Empty, useHomeDestination } from "./HomeSection";

const TodoWorkspace = lazy(() =>
  import("../todo/TodoWorkspace").then(({ TodoWorkspace }) => ({
    default: TodoWorkspace,
  })),
);

export function HomeEditor({
  workspace,
  item,
  onBack,
}: {
  workspace: "tasks" | "notes";
  item: HomeItem;
  onBack: () => void;
}) {
  const notes = workspace === "notes";
  const base = useHomeDestination(notes ? "notes" : "todo");
  const params = new URLSearchParams({
    [notes ? "noteId" : "taskId"]: item.id,
    visit: item.visit,
  });
  return (
    <>
      <DetailHeader
        title={notes ? "Note" : "Task"}
        back={notes ? "Back to saved notes" : "Back to tasks"}
        onBack={onBack}
        href={item.create ? undefined : `${base}&${params}`}
        destination={notes ? "Notes" : "Tasks"}
      />
      <Suspense fallback={<Empty loading>{null}</Empty>}>
        <TodoWorkspace workspace={workspace} item={item} onBack={onBack} />
      </Suspense>
    </>
  );
}
