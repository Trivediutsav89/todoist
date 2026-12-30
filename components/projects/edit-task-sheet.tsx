"use client";

import { useEffect, useState, useTransition } from "react";
import {
  addTaskComment,
  deleteTask,
  getTaskDetails,
  updateTask,
} from "@/actions/tasks";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Badge } from "@/components/ui/badge";
import { format } from "date-fns";
import { CalendarIcon, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useServerRefresh } from "@/hooks/use-server-refresh";

type TaskCommentItem = {
  id: string;
  content: string;
  createdAt: Date;
  user: { id: string; name: string; email: string };
};

type TaskHistoryItem = {
  id: string;
  changeType: string;
  oldValue: string | null;
  newValue: string | null;
  changedAt: Date;
  changedBy: { id: string; name: string; email: string };
};

interface EditTaskSheetProps {
  task: {
    id: string;
    title: string;
    description: string | null;
    priority: "LOW" | "MEDIUM" | "HIGH";
    dueDate: Date | null;
    listId: string;
    status: "PENDING" | "IN_PROGRESS" | "COMPLETED";
    assignedTo: { id: string; name: string; email: string } | null;
    updatedAt: Date;
  };
  projectId: string;
  lists: { id: string; name: string }[];
  members: { id: string; name: string; email: string }[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function EditTaskSheet({
  task,
  projectId,
  lists,
  members,
  open,
  onOpenChange,
}: EditTaskSheetProps) {
  const [date, setDate] = useState<Date | undefined>(
    task.dueDate ? new Date(task.dueDate) : undefined,
  );
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [details, setDetails] = useState<{
    comments: TaskCommentItem[];
    history: TaskHistoryItem[];
  }>({ comments: [], history: [] });
  const [loadedDetailsKey, setLoadedDetailsKey] = useState<string | null>(null);
  const [detailsVersion, setDetailsVersion] = useState(0);
  const refresh = useServerRefresh();

  const detailsKey = `${task.id}:${projectId}:${task.updatedAt}:${detailsVersion}`;
  const detailsLoading = open && loadedDetailsKey !== detailsKey;

  useEffect(() => {
    if (!open) return;
    let active = true;
    getTaskDetails(task.id, projectId)
      .then((result) => {
        if (!active) return;
        setDetails(result ?? { comments: [], history: [] });
        setLoadedDetailsKey(detailsKey);
      })
      .catch(() => {
        if (active) setLoadedDetailsKey(detailsKey);
      });
    return () => {
      active = false;
    };
  }, [open, task.id, projectId, detailsKey]);

  async function handleSubmit(formData: FormData) {
    if (submitting) return;
    setSubmitting(true);
    const data = {
      title: formData.get("title") as string,
      description: (formData.get("description") as string) || null,
      priority: formData.get("priority"),
      status: formData.get("status"),
      listId: formData.get("listId"),
      assignedToId:
        formData.get("assignedToId") === "unassigned"
          ? null
          : formData.get("assignedToId"),
      dueDate: date ? date.toISOString() : null,
    };

    try {
      const result = await updateTask(task.id, projectId, data);
      if (result?.success) {
        toast.success("Task updated");
        onOpenChange(false);
        refresh();
      } else {
        toast.error(result?.error || "Failed to update task");
      }
    } catch {
      toast.error("Failed to update task");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (submitting) return;
    if (!confirm("Are you sure you want to delete this task?")) return;
    setSubmitting(true);

    try {
      const result = await deleteTask(task.id, projectId);
      if (result?.success) {
        toast.success("Task deleted");
        onOpenChange(false);
        refresh();
      } else {
        toast.error(result?.error || "Failed to delete task");
      }
    } catch {
      toast.error("Failed to delete task");
    } finally {
      setSubmitting(false);
    }
  }

  function handleAddComment() {
    if (isPending || !comment.trim()) return;
    startTransition(async () => {
      try {
        const result = await addTaskComment({
          taskId: task.id,
          projectId,
          content: comment,
        });

        if (result?.success) {
          toast.success("Comment added");
          setComment("");
          setDetailsVersion((version) => version + 1);
          refresh();
        } else {
          toast.error(result?.error || "Failed to add comment");
        }
      } catch {
        toast.error("Failed to add comment");
      }
    });
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="sm:max-w-[640px] overflow-hidden">
        <SheetHeader>
          <SheetTitle>{task.title}</SheetTitle>
          <SheetDescription>
            Update task details, collaborate through comments, and review change
            history.
          </SheetDescription>
        </SheetHeader>

        <ScrollArea className="h-[calc(100vh-130px)] pr-4">
          <form action={handleSubmit} className="space-y-6 pt-6">
            <div className="grid gap-2">
              <Label htmlFor="edit-title">Task Title</Label>
              <Input
                id="edit-title"
                name="title"
                defaultValue={task.title}
                required
              />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="edit-description">Description</Label>
              <Textarea
                id="edit-description"
                name="description"
                defaultValue={task.description || ""}
                className="min-h-[96px]"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-2">
                <Label htmlFor="edit-priority">Priority</Label>
                <Select name="priority" defaultValue={task.priority}>
                  <SelectTrigger id="edit-priority">
                    <SelectValue placeholder="Select priority" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="LOW">Low</SelectItem>
                    <SelectItem value="MEDIUM">Medium</SelectItem>
                    <SelectItem value="HIGH">High</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="grid gap-2">
                <Label htmlFor="edit-status">Status</Label>
                <Select name="status" defaultValue={task.status}>
                  <SelectTrigger id="edit-status">
                    <SelectValue placeholder="Select status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PENDING">Pending</SelectItem>
                    <SelectItem value="IN_PROGRESS">In Progress</SelectItem>
                    <SelectItem value="COMPLETED">Completed</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-2">
                <Label htmlFor="edit-list">Board Column</Label>
                <Select name="listId" defaultValue={task.listId}>
                  <SelectTrigger id="edit-list">
                    <SelectValue placeholder="Select column" />
                  </SelectTrigger>
                  <SelectContent>
                    {lists.map((list) => (
                      <SelectItem key={list.id} value={list.id}>
                        {list.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="grid gap-2">
                <Label htmlFor="edit-assignee">Assignee</Label>
                <Select
                  name="assignedToId"
                  defaultValue={task.assignedTo?.id ?? "unassigned"}
                >
                  <SelectTrigger id="edit-assignee">
                    <SelectValue placeholder="Select assignee" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="unassigned">Unassigned</SelectItem>
                    {members.map((member) => (
                      <SelectItem key={member.id} value={member.id}>
                        {member.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-2">
              <Label>Due Date</Label>
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    className={cn(
                      "w-full justify-start text-left font-normal",
                      !date && "text-muted-foreground",
                    )}
                  >
                    <CalendarIcon className="mr-2 h-4 w-4" />
                    {date ? format(date, "PPP") : "Pick a date"}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0">
                  <Calendar mode="single" selected={date} onSelect={setDate} />
                </PopoverContent>
              </Popover>
            </div>

            <div className="space-y-3 border-t pt-5">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold">Comments</h3>
                <Badge variant="outline">{details.comments.length}</Badge>
              </div>
              <div className="space-y-3">
                {detailsLoading && details.comments.length === 0 ? (
                  <div className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
                    Loading comments...
                  </div>
                ) : details.comments.length === 0 ? (
                  <div className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
                    No comments yet.
                  </div>
                ) : (
                  details.comments.map((entry) => (
                    <div key={entry.id} className="rounded-lg border p-3">
                      <div className="flex items-center justify-between gap-3">
                        <div className="font-medium text-sm">{entry.user.name}</div>
                        <div className="text-xs text-muted-foreground">
                          {format(new Date(entry.createdAt), "PP p")}
                        </div>
                      </div>
                      <p className="mt-2 text-sm text-muted-foreground">
                        {entry.content}
                      </p>
                    </div>
                  ))
                )}
              </div>
              <div className="space-y-2">
                <Textarea
                  value={comment}
                  onChange={(event) => setComment(event.target.value)}
                  placeholder="Add a comment for your team"
                  className="min-h-[84px]"
                />
                <div className="flex justify-end">
                  <Button
                    type="button"
                    onClick={handleAddComment}
                    disabled={isPending || comment.trim().length === 0}
                  >
                    Add Comment
                  </Button>
                </div>
              </div>
            </div>

            <div className="space-y-3 border-t pt-5">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold">History</h3>
                <Badge variant="outline">{details.history.length}</Badge>
              </div>
              <div className="space-y-3">
                {detailsLoading && details.history.length === 0 ? (
                  <div className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
                    Loading history...
                  </div>
                ) : details.history.length === 0 ? (
                  <div className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
                    No history recorded yet.
                  </div>
                ) : (
                  details.history.map((entry) => (
                    <div key={entry.id} className="rounded-lg border p-3">
                      <div className="flex items-center justify-between gap-3">
                        <div className="font-medium text-sm">
                          {entry.changeType.replaceAll("_", " ")}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {format(new Date(entry.changedAt), "PP p")}
                        </div>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {entry.changedBy.name}
                      </p>
                      {(entry.oldValue || entry.newValue) && (
                        <p className="mt-2 text-sm text-muted-foreground">
                          {entry.oldValue || "Empty"} to {entry.newValue || "Empty"}
                        </p>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>

            <SheetFooter className="flex-col gap-2 border-t pt-4 sm:flex-row">
              <Button
                type="button"
                variant="destructive"
                onClick={handleDelete}
                disabled={submitting}
                className="sm:mr-auto"
              >
                <Trash2 className="mr-2 h-4 w-4" />
                Delete
              </Button>
              <Button type="submit" disabled={submitting}>Save Changes</Button>
            </SheetFooter>
          </form>
        </ScrollArea>
      </SheetContent>
    </Sheet>
  );
}
