import { expect, it } from "vitest";
import { tasksByPriority, setTaskCompletion } from "./priorities";

const base = { title: "Task", notes: "private details", createdAt: 1 };
const tasks = [
  { ...base, id: "later", deadline: { at: 103 } },
  { ...base, id: "earlier", deadline: { at: 101 } },
  { ...base, id: "urgent", priority: "urgent", deadline: { at: 102 } },
  { ...base, id: "low", priority: "unimportant" },
  { ...base, id: "promoted", priority: "unimportant" },
  { ...base, id: "done", completedAt: 105, order: -10 },
];

it("shows urgent and rule-promoted tasks before important ones without exposing notes", () => {
  const result = tasksByPriority(tasks, [
    {
      id: "sig",
      taskId: "promoted",
      kind: "urgent",
      due: null,
      at: 5,
      source: "tasks",
    },
  ]);
  expect(result.map((t) => t.id)).toEqual([
    "urgent",
    "promoted",
    "earlier",
    "later",
    "low",
    "done",
  ]);
  expect(result.map((t) => t.priority)).toEqual([
    "Urgent",
    "Urgent",
    "Important",
    "Important",
    "Unimportant",
    "Completed",
  ]);
  expect(result[0]).not.toHaveProperty("notes");
});
it("completes only the selected task and respects the checklist's completed ordering", () => {
  const saved = setTaskCompletion(tasks, "urgent", true, 100);
  expect(saved[2]).toMatchObject({
    completedAt: 106,
    order: -11,
    notes: base.notes,
    deadline: { at: 102 },
  });
  expect(saved.filter((t) => t.id !== "urgent")).toEqual(
    tasks.filter((t) => t.id !== "urgent"),
  );
  expect(setTaskCompletion(saved, "urgent", true, 200)).toEqual(saved);
  const reopened = setTaskCompletion(saved, "urgent", false, 220);
  expect(reopened[2].completedAt).toBeNull();
  expect(tasksByPriority(reopened, [])[0].priority).toBe("Urgent");
  expect(
    tasksByPriority(saved, [])
      .slice(-2)
      .map((t) => t.id),
  ).toEqual(["urgent", "done"]);
});
