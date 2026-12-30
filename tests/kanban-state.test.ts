import assert from "node:assert/strict";
import test from "node:test";
import {
  findContainerId,
  moveTaskBetweenLists,
  reorderTaskWithinList,
  resolveDragResult,
} from "../lib/kanban-state";
import type { KanbanList, KanbanTask } from "../types/kanban";

function task(id: string, listId: string): KanbanTask {
  return {
    id,
    listId,
    assignedToId: null,
    title: id,
    description: null,
    priority: "MEDIUM",
    status: "PENDING",
    dueDate: null,
    position: 0,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    assignedTo: null,
    comments: [],
    history: [],
  } as KanbanTask;
}

function list(id: string, taskIds: string[]): KanbanList {
  return {
    id,
    projectId: "project-1",
    name: id,
    tasks: taskIds.map((taskId) => task(taskId, id)),
  } as KanbanList;
}

function board(): KanbanList[] {
  return [list("todo", ["t1", "t2"]), list("doing", ["t3"]), list("done", [])];
}

const ids = (items: KanbanList[], listId: string) =>
  items.find((item) => item.id === listId)!.tasks.map((entry) => entry.id);

test("findContainerId resolves both column ids and task ids", () => {
  const lists = board();
  assert.equal(findContainerId(lists, "doing"), "doing");
  assert.equal(findContainerId(lists, "t3"), "doing");
  assert.equal(findContainerId(lists, "missing"), undefined);
});

test("cross-column move updates list membership without mutating input", () => {
  const before = board();
  const after = moveTaskBetweenLists(before, "t1", "todo", "done");

  assert.deepEqual(ids(after, "todo"), ["t2"]);
  assert.deepEqual(ids(after, "done"), ["t1"]);
  assert.equal(after[2].tasks[0].listId, "done");
  // Original snapshot is intact — required for rollback.
  assert.deepEqual(ids(before, "todo"), ["t1", "t2"]);
  assert.deepEqual(ids(before, "done"), []);
});

test("cross-column move inserts relative to the hovered task", () => {
  const after = moveTaskBetweenLists(board(), "t1", "todo", "doing", "t3", true);
  assert.deepEqual(ids(after, "doing"), ["t3", "t1"]);
});

test("same-column reorder changes order and is a no-op on self drop", () => {
  const reordered = reorderTaskWithinList(board(), "todo", "t1", "t2");
  assert.deepEqual(ids(reordered, "todo"), ["t2", "t1"]);

  const noop = reorderTaskWithinList(board(), "todo", "t1", "t1");
  assert.equal(noop === board(), false); // new array, but same order
  assert.deepEqual(ids(noop, "todo"), ["t1", "t2"]);
});

test("resolveDragResult reports the destination column and persisted order", () => {
  const origin = board();
  const moved = resolveDragResult(origin, "t1", "todo", "done");
  assert.equal(moved.changed, true);
  assert.equal(moved.targetListId, "done");
  assert.deepEqual(moved.orderedTaskIds, ["t1"]);

  const reordered = resolveDragResult(origin, "t1", "todo", "t2");
  assert.equal(reordered.changed, true);
  assert.equal(reordered.targetListId, "todo");
  assert.deepEqual(reordered.orderedTaskIds, ["t2", "t1"]);
});

test("resolveDragResult treats an invalid drop as a no-op", () => {
  const origin = board();
  const result = resolveDragResult(origin, "t1", "todo", "nowhere");
  assert.equal(result.changed, false);
  assert.equal(result.lists, origin);
  assert.equal(result.orderedTaskIds, undefined);
});
