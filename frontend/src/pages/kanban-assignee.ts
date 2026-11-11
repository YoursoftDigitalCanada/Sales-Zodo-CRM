type TaskAssignee = {
  user?: {
    firstName?: string | null;
    lastName?: string | null;
    email?: string | null;
  } | null;
} | null | undefined;

export function formatKanbanAssignee(assignee: TaskAssignee): string {
  if (!assignee) return "";
  const name = [assignee.user?.firstName, assignee.user?.lastName].filter(Boolean).join(" ").trim();
  return name || assignee.user?.email?.trim() || "Assigned employee";
}
