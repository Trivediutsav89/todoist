"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Calendar } from "lucide-react";
import { format } from "date-fns";
import { useState } from "react";
import { EditTaskSheet } from "./edit-task-sheet";

import { KanbanTask } from "@/types/kanban";

interface TaskCardProps {
  task: KanbanTask;
  projectId: string;
  lists?: { id: string; name: string }[];
  members?: { id: string; name: string; email: string }[];
}

const PRIORITY_COLORS = {
  LOW: "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-900/30 dark:text-blue-300 dark:border-blue-800",
  MEDIUM: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-300 dark:border-amber-800",
  HIGH: "bg-red-50 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-300 dark:border-red-800",
};

export function TaskCard({
  task,
  projectId,
  lists = [],
  members = [],
}: TaskCardProps) {
  const [showEditSheet, setShowEditSheet] = useState(false);

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: task.id,
    data: {
      type: "Task",
      task,
    },
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  if (isDragging) {
    return (
      <div
        ref={setNodeRef}
        style={style}
        className="opacity-30 p-2 rounded-lg border-2 border-primary border-dashed h-[100px] bg-muted/50"
      />
    );
  }

  return (
    <>
      <Card
        ref={setNodeRef}
        style={style}
        {...attributes}
        {...listeners}
        onClick={() => setShowEditSheet(true)}
        className="cursor-grab active:cursor-grabbing hover:shadow-lg transition-all duration-300 group animate-in fade-in zoom-in-95 hover:ring-2 hover:ring-primary/20 relative hover:-translate-y-0.5 border-border/50 bg-card"
      >
        <CardHeader className="p-3 pb-0 space-y-0">
          <div className="flex justify-between items-start">
            <Badge
              variant="outline"
              className={`text-[10px] px-1.5 py-0 font-medium ${PRIORITY_COLORS[task.priority]}`}
            >
              {task.priority}
            </Badge>
            {task.assignedTo && (
              <Avatar className="h-5 w-5 border border-background">
                <AvatarFallback className="text-[9px] bg-primary/10 text-primary">
                  {task.assignedTo.name.charAt(0)}
                </AvatarFallback>
              </Avatar>
            )}
          </div>
        </CardHeader>
        <CardContent className="p-3 pt-2">
          <p className="font-medium text-sm leading-tight text-card-foreground line-clamp-2">
            {task.title}
          </p>
        </CardContent>
        {task.dueDate && (
          <CardFooter className="p-3 pt-0">
            <div
              className={`text-[10px] flex items-center ${new Date(task.dueDate) < new Date() ? "text-red-500 font-medium" : "text-muted-foreground"}`}
            >
              <Calendar className="mr-1 h-3 w-3" />
              {format(new Date(task.dueDate), "MMM d")}
            </div>
          </CardFooter>
        )}
      </Card>

      <EditTaskSheet
        key={`${task.id}-${task.updatedAt.toString()}-${showEditSheet ? "open" : "closed"}`}
        task={task}
        projectId={projectId}
        lists={lists}
        members={members}
        open={showEditSheet}
        onOpenChange={setShowEditSheet}
      />
    </>
  );
}
