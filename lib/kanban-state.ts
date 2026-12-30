import type { KanbanList, KanbanTask } from "@/types/kanban";

type BoardList = Pick<KanbanList, "id" | "name" | "tasks">;

/**
 * Resolve which column a drag id refers to. Column ids and task ids share the
 * same dnd-kit id space, so a list id wins when both could match.
 */
export function findContainerId(lists: BoardList[], id: string): string | undefined {
  if (lists.some((list) => list.id === id)) return id;
  return lists.find((list) => list.tasks.some((task) => task.id === id))?.id;
}

/**
 * Move a task into another column, optionally inserting it relative to a task.
 * Returns a new list array; the input is never mutated.
 */
export function moveTaskBetweenLists(
  lists: KanbanList[],
  taskId: string,
  fromListId: string,
  toListId: string,
  overTaskId?: string,
  insertAfter = false,
): KanbanList[] {
  if (fromListId === toListId) return lists;

  const sourceIndex = lists.findIndex((list) => list.id === fromListId);
  const targetIndex = lists.findIndex((list) => list.id === toListId);
  if (sourceIndex < 0 || targetIndex < 0) return lists;

  const source = lists[sourceIndex];
  const target = lists[targetIndex];
  const taskIndex = source.tasks.findIndex((task) => task.id === taskId);
  if (taskIndex < 0) return lists;

  const movedTask: KanbanTask = { ...source.tasks[taskIndex], listId: toListId };
  const sourceTasks = source.tasks.filter((task) => task.id !== taskId);
  const targetTasks = target.tasks.filter((task) => task.id !== taskId);

  const overIndex = overTaskId
    ? targetTasks.findIndex((task) => task.id === overTaskId)
    : -1;
  const insertIndex =
    overIndex >= 0
      ? overIndex + (insertAfter ? 1 : 0)
      : targetTasks.length;

  targetTasks.splice(insertIndex, 0, movedTask);

  const next = [...lists];
  next[sourceIndex] = { ...source, tasks: sourceTasks };
  next[targetIndex] = { ...target, tasks: targetTasks };
  return next;
}

/** Reorder a task inside its current column. Returns a new list array. */
export function reorderTaskWithinList(
  lists: KanbanList[],
  listId: string,
  activeId: string,
  overId: string,
): KanbanList[] {
  const listIndex = lists.findIndex((list) => list.id === listId);
  if (listIndex < 0) return lists;

  const list = lists[listIndex];
  const oldIndex = list.tasks.findIndex((task) => task.id === activeId);
  // Dropping on the column itself means "move to the end".
  const newIndex =
    list.id === overId
      ? list.tasks.length - 1
      : list.tasks.findIndex((task) => task.id === overId);

  if (oldIndex < 0 || newIndex < 0 || oldIndex === newIndex) return lists;

  const tasks = [...list.tasks];
  const [moved] = tasks.splice(oldIndex, 1);
  tasks.splice(newIndex, 0, moved);

  const next = [...lists];
  next[listIndex] = { ...list, tasks };
  return next;
}

export function getOrderedTaskIds(list: BoardList): string[] {
  return list.tasks.map((task) => task.id);
}

/**
 * Compute the result of a drop from the drag's ORIGINAL snapshot.
 * Callers can apply `lists` optimistically and roll back to the input snapshot
 * if the server rejects the mutation.
 */
export function resolveDragResult(
  originLists: KanbanList[],
  taskId: string,
  originListId: string,
  overId: string,
  insertAfter = false,
) {
  const overListId = findContainerId(originLists, overId);
  if (!overListId) {
    return { lists: originLists, changed: false };
  }

  const lists =
    overListId !== originListId
      ? moveTaskBetweenLists(
          originLists,
          taskId,
          originListId,
          overListId,
          overListId === overId ? undefined : overId,
          insertAfter,
        )
      : reorderTaskWithinList(originLists, originListId, taskId, overId);

  const changed = lists !== originLists;
  const target = changed
    ? lists.find((list) => list.tasks.some((task) => task.id === taskId))
    : undefined;

  return {
    lists,
    changed,
    targetListId: target?.id,
    orderedTaskIds: target ? getOrderedTaskIds(target) : undefined,
  };
}
