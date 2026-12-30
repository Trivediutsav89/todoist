"use client";

import { useEffect, useRef, useState } from "react";
import {
  DndContext,
  DragOverlay,
  closestCorners,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragStartEvent,
  DragOverEvent,
  DragEndEvent,
  defaultDropAnimationSideEffects,
  DropAnimation,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { toast } from "sonner";
import { KanbanColumn } from "./kanban-column";
import { TaskCard } from "./task-card";
import { moveTask } from "@/actions/tasks";
import { useServerRefresh } from "@/hooks/use-server-refresh";
import {
  findContainerId,
  moveTaskBetweenLists,
  resolveDragResult,
} from "@/lib/kanban-state";

import { KanbanProject, KanbanTask, KanbanList } from "@/types/kanban";

interface KanbanBoardProps {
  project: KanbanProject;
}

const dropAnimation: DropAnimation = {
  sideEffects: defaultDropAnimationSideEffects({
    styles: {
      active: {
        opacity: "0.5",
      },
    },
  }),
};

type DragOrigin = {
  lists: KanbanList[];
  taskId: string;
  listId: string;
};

export function KanbanBoard({ project }: KanbanBoardProps) {
  const [lists, setLists] = useState<KanbanList[]>(project.taskLists);
  const [activeTask, setActiveTask] = useState<KanbanTask | null>(null);
  const refresh = useServerRefresh();

  const originRef = useRef<DragOrigin | null>(null);
  const draggingRef = useRef(false);
  const pendingRef = useRef(false);

  // Server data is the source of truth. Resync whenever a refreshed page
  // delivers new props, but never while the user is mid-drag or a move is in
  // flight (that would discard the optimistic state).
  useEffect(() => {
    if (draggingRef.current || pendingRef.current) return;
    setLists(project.taskLists);
  }, [project.taskLists]);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 5 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  function handleDragStart(event: DragStartEvent) {
    const taskId = event.active.id as string;
    const list = project.taskLists.find((item) =>
      item.tasks.some((task) => task.id === taskId),
    );
    if (!list) return;

    originRef.current = {
      // Snapshot: dragOver mutates local state, so dragEnd must use the origin.
      lists: project.taskLists.map((item) => ({
        ...item,
        tasks: [...item.tasks],
      })),
      taskId,
      listId: list.id,
    };
    draggingRef.current = true;
    setActiveTask(list.tasks.find((task) => task.id === taskId) ?? null);
  }

  function handleDragOver(event: DragOverEvent) {
    const { active, over } = event;
    const overId = over?.id as string | undefined;
    if (!overId || active.id === overId || !originRef.current) return;

    const origin = originRef.current;
    const activeListId = findContainerId(lists, String(active.id)) ?? origin.listId;
    const overListId = findContainerId(lists, overId);
    if (!overListId || overListId === activeListId) return;

    const overTaskId = overListId === overId ? undefined : overId;
    const insertAfter = Boolean(
      over &&
        overTaskId &&
        active.rect.current.translated &&
        active.rect.current.translated.top > over.rect.top + over.rect.height,
    );

    setLists((current) =>
      moveTaskBetweenLists(
        current,
        String(active.id),
        activeListId,
        overListId,
        overTaskId,
        insertAfter,
      ),
    );
  }

  async function handleDragEnd(event: DragEndEvent) {
    const origin = originRef.current;
    draggingRef.current = false;
    setActiveTask(null);

    if (!origin) return;

    const { active, over } = event;
    const overId = over?.id as string | undefined;
    if (!overId) {
      setLists(origin.lists);
      originRef.current = null;
      return;
    }

    const insertAfter = Boolean(
      over &&
        active.rect.current.translated &&
        active.rect.current.translated.top > over.rect.top + over.rect.height,
    );
    const outcome = resolveDragResult(
      origin.lists,
      origin.taskId,
      origin.listId,
      overId,
      insertAfter,
    );

    // No-op: restore the snapshot so any dragOver preview is discarded.
    if (!outcome.changed || !outcome.targetListId || !outcome.orderedTaskIds) {
      setLists(origin.lists);
      originRef.current = null;
      return;
    }

    setLists(outcome.lists);
    pendingRef.current = true;
    try {
      const result = await moveTask({
        taskId: origin.taskId,
        projectId: project.id,
        listId: outcome.targetListId,
        orderedTaskIds: outcome.orderedTaskIds,
      });

      if (result?.success) {
        refresh();
      } else {
        // Optimistic rollback: never show a move the server rejected.
        setLists(origin.lists);
        toast.error(result?.error || "Failed to move task");
      }
    } catch {
      setLists(origin.lists);
      toast.error("Failed to move task");
    } finally {
      pendingRef.current = false;
      originRef.current = null;
    }
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
    >
      <div className="flex h-full gap-6 overflow-x-auto pb-6 px-2 snap-x">
        {lists.map((list) => (
          <KanbanColumn
            key={list.id}
            column={list}
            projectId={project.id}
            lists={lists.map((item) => ({ id: item.id, name: item.name }))}
            members={project.members.map((member) => member.user)}
          />
        ))}
      </div>
      <DragOverlay dropAnimation={dropAnimation}>
        {activeTask ? (
          <TaskCard
            task={activeTask}
            projectId={project.id}
            lists={lists.map((list) => ({ id: list.id, name: list.name }))}
            members={project.members.map((member) => member.user)}
          />
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
