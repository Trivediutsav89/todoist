import { z } from "zod";

export const moveTaskSchema = z.object({
  taskId: z.string().min(1),
  projectId: z.string().min(1),
  listId: z.string().min(1),
  orderedTaskIds: z.array(z.string().min(1)).optional(),
});

export type MoveTaskInput = z.infer<typeof moveTaskSchema>;

export class InvalidMoveError extends Error {}

/**
 * Normalize the order sent by the client.
 *
 * - Rejects duplicate/unknown task ids (invalid operation).
 * - Preserves tasks the client did not know about, appending them in their
 *   current order so a stale client can never silently delete an ordering.
 * - With no supplied order, moves the task to the front of its new column.
 */
export function normalizeOrderedTaskIds(
  orderedTaskIds: string[] | undefined,
  taskId: string,
  currentIds: string[],
): string[] {
  if (!orderedTaskIds) {
    return [taskId, ...currentIds.filter((id) => id !== taskId)];
  }

  if (new Set(orderedTaskIds).size !== orderedTaskIds.length) {
    throw new InvalidMoveError("Invalid task ordering: duplicate task ids");
  }

  const allowed = new Set([...currentIds, taskId]);
  if (orderedTaskIds.some((id) => !allowed.has(id))) {
    throw new InvalidMoveError("Invalid task ordering: unknown task");
  }

  const order = [...orderedTaskIds];
  for (const id of currentIds) {
    if (!order.includes(id)) order.push(id);
  }
  return order;
}
