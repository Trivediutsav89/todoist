import assert from "node:assert/strict";
import test from "node:test";
import {
  InvalidMoveError,
  moveTaskSchema,
  normalizeOrderedTaskIds,
} from "../lib/task-move";

test("moveTaskSchema validates required ids and optional order", () => {
  assert.equal(
    moveTaskSchema.safeParse({
      taskId: "t1",
      projectId: "p1",
      listId: "l1",
    }).success,
    true,
  );
  assert.equal(
    moveTaskSchema.safeParse({ taskId: "", projectId: "p1", listId: "l1" })
      .success,
    false,
  );
  assert.equal(
    moveTaskSchema.safeParse({
      taskId: "t1",
      projectId: "p1",
      listId: "l1",
      orderedTaskIds: [""],
    }).success,
    false,
  );
});

test("no supplied order moves the task to the front and keeps every task", () => {
  assert.deepEqual(
    normalizeOrderedTaskIds(undefined, "t2", ["t1", "t2", "t3"]),
    ["t2", "t1", "t3"],
  );
});

test("a supplied order is respected", () => {
  assert.deepEqual(
    normalizeOrderedTaskIds(["t2", "t1", "t3"], "t2", ["t1", "t2", "t3"]),
    ["t2", "t1", "t3"],
  );
});

test("unknown or duplicate ids are rejected", () => {
  assert.throws(
    () => normalizeOrderedTaskIds(["t1", "t1"], "t2", ["t1"]),
    InvalidMoveError,
  );
  assert.throws(
    () => normalizeOrderedTaskIds(["t1", "evil"], "t2", ["t1"]),
    InvalidMoveError,
  );
});

test("a task unknown to a stale client is appended, never dropped", () => {
  assert.deepEqual(
    normalizeOrderedTaskIds(["t2", "t1"], "t2", ["t1", "t2", "t3"]),
    ["t2", "t1", "t3"],
  );
});
