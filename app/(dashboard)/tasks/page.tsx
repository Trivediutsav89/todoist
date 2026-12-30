"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { getWorkspaceTasks, updateTask } from "@/actions/tasks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { format } from "date-fns";
import Link from "next/link";

type WorkspaceTask = Awaited<ReturnType<typeof getWorkspaceTasks>>["tasks"][number];
type WorkspaceProject = Awaited<ReturnType<typeof getWorkspaceTasks>>["projects"][number];
type WorkspaceUser = Awaited<ReturnType<typeof getWorkspaceTasks>>["users"][number];
type TaskWorkspaceFilters = NonNullable<Parameters<typeof getWorkspaceTasks>[0]>;

export default function TasksPage() {
  const [tasks, setTasks] = useState<WorkspaceTask[]>([]);
  const [projects, setProjects] = useState<WorkspaceProject[]>([]);
  const [users, setUsers] = useState<WorkspaceUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState<TaskWorkspaceFilters>({
    query: "",
    priority: "ALL",
    status: "ALL",
    projectId: "ALL",
    assignedToId: "ALL",
    due: "ALL",
  });

  // Only the newest request may write state; prevents stale filter results
  // from overwriting newer ones when requests overlap.
  const requestSeq = useRef(0);

  async function loadTasks(activeFilters = filters, showLoader = true) {
    const seq = ++requestSeq.current;
    if (showLoader) {
      setLoading(true);
    }
    try {
      const data = await getWorkspaceTasks(activeFilters);
      if (seq !== requestSeq.current) return;
      setTasks(data.tasks);
      setProjects(data.projects);
      setUsers(data.users);
    } catch {
      if (seq === requestSeq.current) toast.error("Failed to load tasks");
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }

  function updateFilters(
    updater:
      | typeof filters
      | ((current: typeof filters) => typeof filters),
  ) {
    setLoading(true);
    setFilters(updater);
  }

  useEffect(() => {
    let active = true;
    const seq = ++requestSeq.current;

    getWorkspaceTasks(filters)
      .then((data) => {
        if (!active || seq !== requestSeq.current) return;
        setTasks(data.tasks);
        setProjects(data.projects);
        setUsers(data.users);
      })
      .catch(() => {
        if (active && seq === requestSeq.current) toast.error("Failed to load tasks");
      })
      .finally(() => {
        if (active && seq === requestSeq.current) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [filters]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Tasks Workspace</h1>
          <p className="text-sm text-muted-foreground">
            Review assigned work, filter across projects, and update tasks in one place.
          </p>
        </div>
        <Badge variant="outline">{tasks.length} tasks</Badge>
      </div>

      <div className="grid gap-3 rounded-xl border bg-card p-4 md:grid-cols-2 xl:grid-cols-6">
        <Input
          value={filters.query}
          onChange={(event) =>
            updateFilters((current) => ({ ...current, query: event.target.value }))
          }
          placeholder="Search tasks or projects"
        />
        <Select
          value={filters.priority}
          onValueChange={(value) =>
            updateFilters((current) => ({
              ...current,
              priority: value as TaskWorkspaceFilters["priority"],
            }))
          }
        >
          <SelectTrigger>
            <SelectValue placeholder="Priority" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All priorities</SelectItem>
            <SelectItem value="LOW">Low</SelectItem>
            <SelectItem value="MEDIUM">Medium</SelectItem>
            <SelectItem value="HIGH">High</SelectItem>
          </SelectContent>
        </Select>
        <Select
          value={filters.status}
          onValueChange={(value) =>
            updateFilters((current) => ({
              ...current,
              status: value as TaskWorkspaceFilters["status"],
            }))
          }
        >
          <SelectTrigger>
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All statuses</SelectItem>
            <SelectItem value="PENDING">Pending</SelectItem>
            <SelectItem value="IN_PROGRESS">In Progress</SelectItem>
            <SelectItem value="COMPLETED">Completed</SelectItem>
          </SelectContent>
        </Select>
        <Select
          value={filters.projectId}
          onValueChange={(value) =>
            updateFilters((current) => ({
              ...current,
              projectId: value as TaskWorkspaceFilters["projectId"],
            }))
          }
        >
          <SelectTrigger>
            <SelectValue placeholder="Project" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All projects</SelectItem>
            {projects.map((project) => (
              <SelectItem key={project.id} value={project.id}>
                {project.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={filters.assignedToId}
          onValueChange={(value) =>
            updateFilters((current) => ({
              ...current,
              assignedToId: value as TaskWorkspaceFilters["assignedToId"],
            }))
          }
        >
          <SelectTrigger>
            <SelectValue placeholder="Assignee" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">Any assignee</SelectItem>
            <SelectItem value="UNASSIGNED">Unassigned</SelectItem>
            {users.map((user) => (
              <SelectItem key={user.id} value={user.id}>
                {user.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={filters.due}
          onValueChange={(value) =>
            updateFilters((current) => ({
              ...current,
              due: value as TaskWorkspaceFilters["due"],
            }))
          }
        >
          <SelectTrigger>
            <SelectValue placeholder="Due" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">Any due date</SelectItem>
            <SelectItem value="TODAY">Due today</SelectItem>
            <SelectItem value="OVERDUE">Overdue</SelectItem>
            <SelectItem value="UPCOMING">Upcoming</SelectItem>
            <SelectItem value="NO_DATE">No due date</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="overflow-hidden rounded-xl border bg-card">
        <div className="grid grid-cols-[2fr_1fr_1fr_1fr_120px] gap-4 border-b px-4 py-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          <div>Task</div>
          <div>Project</div>
          <div>Status</div>
          <div>Due</div>
          <div className="text-right">Action</div>
        </div>
        {loading ? (
          <div className="p-6 text-sm text-muted-foreground">Loading tasks...</div>
        ) : tasks.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted-foreground">
            No tasks match the current filters.
          </div>
        ) : (
          tasks.map((task) => (
            <div
              key={task.id}
              className="grid grid-cols-[2fr_1fr_1fr_1fr_120px] gap-4 border-b px-4 py-4 last:border-b-0"
            >
              <div>
                <div className="font-medium">{task.title}</div>
                {task.description && (
                  <div className="mt-1 line-clamp-2 text-sm text-muted-foreground">
                    {task.description}
                  </div>
                )}
                <div className="mt-2 flex gap-2">
                  <Badge variant="secondary">{task.priority}</Badge>
                  {task.assignedTo && (
                    <Badge variant="outline">{task.assignedTo.name}</Badge>
                  )}
                </div>
              </div>
              <div className="text-sm">{task.project.name}</div>
              <div>
                <Badge variant="outline">{task.status}</Badge>
              </div>
              <div className="text-sm text-muted-foreground">
                {task.dueDate ? format(new Date(task.dueDate), "PP") : "No due date"}
              </div>
              <div className="flex justify-end gap-2">
                {task.status !== "COMPLETED" && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={async () => {
                      const result = await updateTask(task.id, task.project.id, {
                        status: "COMPLETED",
                      });
                      if (result?.error) {
                        toast.error(result.error);
                        return;
                      }
                      await loadTasks(filters, false);
                    }}
                  >
                    Complete
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  asChild
                >
                  <Link href={`/projects/${task.project.id}`}>Open</Link>
                </Button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
