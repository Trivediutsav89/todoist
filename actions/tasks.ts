"use server";

import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { Prisma, Priority, TaskStatus } from "@/lib/generated/prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  InvalidMoveError,
  moveTaskSchema,
  normalizeOrderedTaskIds,
} from "@/lib/task-move";
import { resolveAdminAccess } from "@/lib/authz";

const priorityEnum = z.enum(["LOW", "MEDIUM", "HIGH"]);
const statusEnum = z.enum(["PENDING", "IN_PROGRESS", "COMPLETED"]);

const createTaskSchema = z.object({
  listId: z.string().min(1),
  projectId: z.string().min(1),
  title: z.string().min(1, "Title is required"),
  description: z.string().optional(),
  priority: priorityEnum,
  dueDate: z.string().optional(),
  assignedToId: z.string().optional(),
});

const updateTaskSchema = z.object({
  title: z.string().min(1, "Title is required").optional(),
  description: z.string().nullable().optional(),
  priority: priorityEnum.optional(),
  dueDate: z.string().nullable().optional(),
  assignedToId: z.string().nullable().optional(),
  status: statusEnum.optional(),
  listId: z.string().min(1).optional(),
});

const taskCommentSchema = z.object({
  taskId: z.string().min(1),
  projectId: z.string().min(1),
  content: z.string().min(1, "Comment cannot be empty").max(1000),
});

/** FormData.get() returns null for missing fields; Zod's optional() rejects null. */
function formString(formData: FormData, key: string): string | undefined {
  const value = formData.get(key);
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

type ProjectAccess = {
  id: string;
  createdById: string;
  members: { userId: string }[];
};

async function requireSessionUser() {
  const session = await auth();
  if (!session?.user?.id) {
    redirect("/login");
  }

  return session.user;
}

async function getProjectAccess(projectId: string): Promise<ProjectAccess | null> {
  return prisma.project.findUnique({
    where: { id: projectId },
    select: {
      id: true,
      createdById: true,
      members: {
        select: {
          userId: true,
        },
      },
    },
  });
}

function canAccessProject(
  project: ProjectAccess,
  userId: string,
  isAdmin: boolean,
) {
  return (
    project.createdById === userId ||
    project.members.some((member) => member.userId === userId) ||
    isAdmin
  );
}

function inferStatusFromListName(name: string): TaskStatus {
  const normalized = name.toLowerCase();
  if (normalized.includes("done") || normalized.includes("complete")) {
    return "COMPLETED";
  }

  if (normalized.includes("progress")) {
    return "IN_PROGRESS";
  }

  return "PENDING";
}

async function ensureAssignableUser(projectId: string, userId?: string | null) {
  if (!userId) return true;

  const member = await prisma.projectMember.findUnique({
    where: {
      projectId_userId: {
        projectId,
        userId,
      },
    },
  });

  return Boolean(member);
}

export async function createTask(formData: FormData) {
  const user = await requireSessionUser();

  const raw = {
    listId: formString(formData, "listId"),
    projectId: formString(formData, "projectId"),
    title: formString(formData, "title"),
    description: formString(formData, "description"),
    priority: formString(formData, "priority") as Priority | undefined,
    dueDate: formString(formData, "dueDate"),
    assignedToId: formString(formData, "assignedToId"),
  };

  const parsed = createTaskSchema.safeParse(raw);
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const project = await getProjectAccess(parsed.data.projectId);
  if (!project) return { error: "Project not found" };
  const isAdmin = await resolveAdminAccess(user.id, user.roles);
  if (!canAccessProject(project, user.id, isAdmin)) {
    return { error: "Unauthorized" };
  }

  const list = await prisma.taskList.findFirst({
    where: {
      id: parsed.data.listId,
      projectId: parsed.data.projectId,
    },
    select: { id: true, name: true },
  });

  if (!list) {
    return { error: "Selected list does not belong to this project" };
  }

  if (!(await ensureAssignableUser(parsed.data.projectId, parsed.data.assignedToId || null))) {
    return { error: "Assignee must be a project member" };
  }

  try {
    const lastTask = await prisma.task.findFirst({
      where: { listId: parsed.data.listId },
      orderBy: { position: "desc" },
      select: { position: true },
    });

    const task = await prisma.task.create({
      data: {
        listId: parsed.data.listId,
        title: parsed.data.title,
        description: parsed.data.description || null,
        priority: parsed.data.priority,
        status: inferStatusFromListName(list.name),
        position: (lastTask?.position ?? -1) + 1,
        dueDate: parsed.data.dueDate ? new Date(parsed.data.dueDate) : undefined,
        assignedToId: parsed.data.assignedToId || undefined,
      },
    });

    await prisma.taskHistory.create({
      data: {
        taskId: task.id,
        changedById: user.id,
        changeType: "CREATED",
        newValue: "Task created",
      },
    });

    revalidatePath(`/projects/${parsed.data.projectId}`);
    revalidatePath("/tasks");
    revalidatePath("/dashboard");
    return { success: true };
  } catch (error) {
    console.error("Failed to create task:", error);
    return { error: "Failed to create task" };
  }
}

export async function updateTask(
  id: string,
  projectId: string,
  data: unknown,
) {
  const user = await requireSessionUser();

  const parsed = updateTaskSchema.safeParse(data);
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const task = await prisma.task.findUnique({
    where: { id },
    include: {
      list: {
        select: {
          id: true,
          name: true,
          projectId: true,
        },
      },
      assignedTo: {
        select: {
          id: true,
          name: true,
        },
      },
    },
  });

  if (!task || task.list.projectId !== projectId) {
    return { error: "Task not found" };
  }

  const project = await getProjectAccess(projectId);
  const isAdmin = await resolveAdminAccess(user.id, user.roles);
  if (!project || !canAccessProject(project, user.id, isAdmin)) {
    return { error: "Unauthorized" };
  }

  const updates: Prisma.TaskUpdateInput = {};
  const historyEntries: Prisma.TaskHistoryCreateManyInput[] = [];

  if (
    parsed.data.assignedToId !== undefined &&
    !(await ensureAssignableUser(projectId, parsed.data.assignedToId))
  ) {
    return { error: "Assignee must be a project member" };
  }

  let nextListId = parsed.data.listId ?? task.listId;
  let nextListName = task.list.name;
  let nextStatus = parsed.data.status ?? task.status;

  if (parsed.data.listId) {
    const nextList = await prisma.taskList.findFirst({
      where: {
        id: parsed.data.listId,
        projectId,
      },
      select: {
        id: true,
        name: true,
      },
    });

    if (!nextList) {
      return { error: "Selected list does not belong to this project" };
    }

    nextListId = nextList.id;
    nextListName = nextList.name;
    if (!parsed.data.status) {
      nextStatus = inferStatusFromListName(nextList.name);
    }
  }

  if (parsed.data.title !== undefined && parsed.data.title !== task.title) {
    updates.title = parsed.data.title;
    historyEntries.push({
      taskId: id,
      changedById: user.id,
      changeType: "TITLE_UPDATED",
      oldValue: task.title,
      newValue: parsed.data.title,
    });
  }

  if (
    parsed.data.description !== undefined &&
    (parsed.data.description ?? null) !== (task.description ?? null)
  ) {
    updates.description = parsed.data.description || null;
    historyEntries.push({
      taskId: id,
      changedById: user.id,
      changeType: "DESCRIPTION_UPDATED",
      oldValue: task.description ?? "",
      newValue: parsed.data.description ?? "",
    });
  }

  if (parsed.data.priority && parsed.data.priority !== task.priority) {
    updates.priority = parsed.data.priority;
    historyEntries.push({
      taskId: id,
      changedById: user.id,
      changeType: "PRIORITY_UPDATED",
      oldValue: task.priority,
      newValue: parsed.data.priority,
    });
  }

  if (parsed.data.dueDate !== undefined) {
    const nextDueDate = parsed.data.dueDate ? new Date(parsed.data.dueDate) : null;
    const currentDueDate = task.dueDate ? task.dueDate.toISOString() : null;
    const nextDueDateValue = nextDueDate ? nextDueDate.toISOString() : null;

    if (currentDueDate !== nextDueDateValue) {
      updates.dueDate = nextDueDate;
      historyEntries.push({
        taskId: id,
        changedById: user.id,
        changeType: "DUE_DATE_UPDATED",
        oldValue: currentDueDate ?? "",
        newValue: nextDueDateValue ?? "",
      });
    }
  }

  if (parsed.data.assignedToId !== undefined) {
    const currentAssignee = task.assignedTo?.id ?? null;
    const nextAssignee = parsed.data.assignedToId || null;

    if (currentAssignee !== nextAssignee) {
      updates.assignedTo = nextAssignee ? { connect: { id: nextAssignee } } : { disconnect: true };
      historyEntries.push({
        taskId: id,
        changedById: user.id,
        changeType: "ASSIGNEE_UPDATED",
        oldValue: task.assignedTo?.name ?? "Unassigned",
        newValue: nextAssignee || "Unassigned",
      });
    }
  }

  if (nextListId !== task.listId) {
    updates.list = { connect: { id: nextListId } };
    // Appended at the end of the destination column; Kanban moves use moveTask().
    const lastTask = await prisma.task.findFirst({
      where: { listId: nextListId },
      orderBy: { position: "desc" },
      select: { position: true },
    });
    updates.position = (lastTask?.position ?? -1) + 1;
    historyEntries.push({
      taskId: id,
      changedById: user.id,
      changeType: "MOVED",
      oldValue: task.list.name,
      newValue: nextListName,
    });
  }

  if (nextStatus !== task.status) {
    updates.status = nextStatus;
    historyEntries.push({
      taskId: id,
      changedById: user.id,
      changeType: "STATUS_UPDATED",
      oldValue: task.status,
      newValue: nextStatus,
    });
  }

  if (Object.keys(updates).length === 0) {
    return { success: true };
  }

  try {
    await prisma.$transaction(async (tx) => {
      await tx.task.update({
        where: { id },
        data: updates,
      });

      if (historyEntries.length > 0) {
        await tx.taskHistory.createMany({
          data: historyEntries,
        });
      }
    });

    revalidatePath(`/projects/${projectId}`);
    revalidatePath("/tasks");
    revalidatePath("/dashboard");
    return { success: true };
  } catch (error) {
    console.error("Failed to update task:", error);
    return { error: "Failed to update task" };
  }
}

/**
 * Persist a Kanban move (column change and/or reordering).
 *
 * The client sends the full destination order so ordering is written in one
 * transaction. A per-project PostgreSQL advisory lock serializes concurrent
 * moves and prevents two clients from producing inconsistent positions.
 */
export async function moveTask(input: unknown) {
  const user = await requireSessionUser();

  const parsed = moveTaskSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }
  const { taskId, projectId, listId, orderedTaskIds } = parsed.data;

  const task = await prisma.task.findUnique({
    where: { id: taskId },
    include: {
      list: { select: { id: true, name: true, projectId: true } },
    },
  });
  if (!task || task.list.projectId !== projectId) {
    return { error: "Task not found" };
  }

  const project = await getProjectAccess(projectId);
  const isAdmin = await resolveAdminAccess(user.id, user.roles);
  if (!project || !canAccessProject(project, user.id, isAdmin)) {
    return { error: "Unauthorized" };
  }

  const targetList = await prisma.taskList.findFirst({
    where: { id: listId, projectId },
    select: { id: true, name: true },
  });
  if (!targetList) {
    return { error: "Selected list does not belong to this project" };
  }

  const nextStatus = inferStatusFromListName(targetList.name);

  try {
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${projectId})::bigint)`;

      const currentTasks = await tx.task.findMany({
        where: { listId },
        select: { id: true, position: true, createdAt: true },
      });
      const currentIds = currentTasks.map((entry) => entry.id);
      const currentOrder = [...currentTasks]
        .sort(
          (a, b) =>
            a.position - b.position || b.createdAt.getTime() - a.createdAt.getTime(),
        )
        .map((entry) => entry.id);

      const finalOrder = normalizeOrderedTaskIds(
        orderedTaskIds,
        taskId,
        currentIds,
      );
      const unchanged =
        task.listId === listId &&
        task.status === nextStatus &&
        finalOrder.join("|") === currentOrder.join("|");
      if (unchanged) return;

      const historyEntries: Prisma.TaskHistoryCreateManyInput[] = [];
      if (task.listId !== listId) {
        historyEntries.push({
          taskId,
          changedById: user.id,
          changeType: "MOVED",
          oldValue: task.list.name,
          newValue: targetList.name,
        });
      }
      if (task.status !== nextStatus) {
        historyEntries.push({
          taskId,
          changedById: user.id,
          changeType: "STATUS_UPDATED",
          oldValue: task.status,
          newValue: nextStatus,
        });
      }

      if (task.listId !== listId) {
        await tx.task.update({
          where: { id: taskId },
          data: {
            list: { connect: { id: listId } },
            status: nextStatus,
            position: finalOrder.indexOf(taskId),
          },
        });
      } else if (task.status !== nextStatus) {
        await tx.task.update({
          where: { id: taskId },
          data: { status: nextStatus },
        });
      }

      for (let index = 0; index < finalOrder.length; index++) {
        const id = finalOrder[index];
        if (task.listId !== listId && id === taskId) continue;
        const current = currentTasks.find((entry) => entry.id === id);
        if (current?.position === index) continue;
        await tx.task.update({ where: { id }, data: { position: index } });
      }

      if (historyEntries.length > 0) {
        await tx.taskHistory.createMany({ data: historyEntries });
      }
    });

    revalidatePath(`/projects/${projectId}`);
    revalidatePath("/tasks");
    revalidatePath("/dashboard");
    return { success: true };
  } catch (error) {
    if (error instanceof InvalidMoveError) return { error: error.message };
    console.error("Failed to move task:", error);
    return { error: "Failed to move task" };
  }
}

export async function deleteTask(id: string, projectId: string) {
  const user = await requireSessionUser();

  const task = await prisma.task.findUnique({
    where: { id },
    select: {
      id: true,
      list: {
        select: {
          projectId: true,
        },
      },
    },
  });

  if (!task || task.list.projectId !== projectId) {
    return { error: "Task not found" };
  }

  const project = await getProjectAccess(projectId);
  const isAdmin = await resolveAdminAccess(user.id, user.roles);
  if (!project || !canAccessProject(project, user.id, isAdmin)) {
    return { error: "Unauthorized" };
  }

  try {
    await prisma.task.delete({
      where: { id },
    });

    revalidatePath(`/projects/${projectId}`);
    revalidatePath("/tasks");
    revalidatePath("/dashboard");
    return { success: true };
  } catch (error) {
    console.error("Failed to delete task:", error);
    return { error: "Failed to delete task" };
  }
}

export async function addTaskComment(input: unknown) {
  const user = await requireSessionUser();
  const parsed = taskCommentSchema.safeParse(input);

  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const task = await prisma.task.findUnique({
    where: { id: parsed.data.taskId },
    select: {
      id: true,
      list: {
        select: {
          projectId: true,
        },
      },
    },
  });

  if (!task || task.list.projectId !== parsed.data.projectId) {
    return { error: "Task not found" };
  }

  const project = await getProjectAccess(parsed.data.projectId);
  const isAdmin = await resolveAdminAccess(user.id, user.roles);
  if (!project || !canAccessProject(project, user.id, isAdmin)) {
    return { error: "Unauthorized" };
  }

  try {
    await prisma.$transaction(async (tx) => {
      await tx.taskComment.create({
        data: {
          taskId: parsed.data.taskId,
          userId: user.id,
          content: parsed.data.content,
        },
      });

      await tx.taskHistory.create({
        data: {
          taskId: parsed.data.taskId,
          changedById: user.id,
          changeType: "COMMENT_ADDED",
          newValue: parsed.data.content.slice(0, 120),
        },
      });
    });

    revalidatePath(`/projects/${parsed.data.projectId}`);
    revalidatePath("/dashboard");
    return { success: true };
  } catch (error) {
    console.error("Failed to add comment:", error);
    return { error: "Failed to add comment" };
  }
}

export async function getMyTasks(
  filter: "all" | "today" | "upcoming" | "overdue" | "nodate" = "all",
) {
  const user = await requireSessionUser();

  const today = new Date();
  const startOfToday = new Date(today);
  startOfToday.setHours(0, 0, 0, 0);
  const endOfToday = new Date(today);
  endOfToday.setHours(23, 59, 59, 999);

  const whereClause: Prisma.TaskWhereInput = {
    assignedToId: user.id,
  };

  if (filter === "today") {
    whereClause.dueDate = {
      gte: startOfToday,
      lte: endOfToday,
    };
  } else if (filter === "upcoming") {
    whereClause.dueDate = {
      gt: endOfToday,
    };
    whereClause.status = { not: "COMPLETED" };
  } else if (filter === "overdue") {
    whereClause.dueDate = {
      lt: new Date(),
    };
    whereClause.status = { not: "COMPLETED" };
  } else if (filter === "nodate") {
    whereClause.dueDate = null;
  }

  const tasks = await prisma.task.findMany({
    where: whereClause,
    include: {
      list: {
        include: {
          project: { select: { name: true, id: true } },
        },
      },
      assignedTo: {
        select: { id: true, name: true, email: true },
      },
      comments: {
        include: {
          user: {
            select: { id: true, name: true, email: true },
          },
        },
        orderBy: { createdAt: "desc" },
      },
      history: {
        include: {
          changedBy: {
            select: { id: true, name: true, email: true },
          },
        },
        orderBy: { changedAt: "desc" },
      },
    },
    orderBy: [{ dueDate: "asc" }, { createdAt: "desc" }],
  });

  return tasks.map((task) => ({
    ...task,
    project: task.list.project,
  }));
}

/**
 * Load comments and history for one task on demand. The Kanban board payload
 * intentionally omits these collections so opening a board does not fetch and
 * serialize every comment/history row in the project.
 */
export async function getTaskDetails(taskId: string, projectId: string) {
  const user = await requireSessionUser();

  const task = await prisma.task.findUnique({
    where: { id: taskId },
    select: {
      list: {
        select: {
          projectId: true,
          project: {
            select: {
              createdById: true,
              members: {
                where: { userId: user.id },
                select: { userId: true },
              },
            },
          },
        },
      },
    },
  });

  if (!task || task.list.projectId !== projectId) return null;

  const allowed =
    task.list.project.createdById === user.id ||
    task.list.project.members.length > 0 ||
    (await resolveAdminAccess(user.id, user.roles));
  if (!allowed) return null;

  const [comments, history] = await Promise.all([
    prisma.taskComment.findMany({
      where: { taskId },
      include: {
        user: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.taskHistory.findMany({
      where: { taskId },
      include: {
        changedBy: { select: { id: true, name: true, email: true } },
      },
      orderBy: { changedAt: "desc" },
    }),
  ]);

  return { comments, history };
}

export async function getWorkspaceTasks(filters?: {
  query?: string;
  priority?: Priority | "ALL";
  status?: TaskStatus | "ALL";
  projectId?: string | "ALL";
  assignedToId?: string | "ALL" | "UNASSIGNED";
  due?: "ALL" | "TODAY" | "OVERDUE" | "UPCOMING" | "NO_DATE";
}) {
  const user = await requireSessionUser();

  // One query provides both the filter options and the accessible project ids,
  // replacing a separate membership lookup.
  const projects = await prisma.project.findMany({
    where: {
      OR: [
        { createdById: user.id },
        { members: { some: { userId: user.id } } },
      ],
    },
    select: {
      id: true,
      name: true,
    },
    orderBy: {
      name: "asc",
    },
  });

  const accessibleProjectIds = projects.map((project) => project.id);

  const andClauses: Prisma.TaskWhereInput[] = [];

  const whereClause: Prisma.TaskWhereInput = {
    OR: [
      { assignedToId: user.id },
      {
        list: {
          projectId: {
            in: accessibleProjectIds,
          },
        },
      },
    ],
  };

  if (filters?.query) {
    andClauses.push({
      OR: [
        { title: { contains: filters.query, mode: "insensitive" } },
        { description: { contains: filters.query, mode: "insensitive" } },
        { list: { project: { name: { contains: filters.query, mode: "insensitive" } } } },
      ],
    });
  }

  if (filters?.priority && filters.priority !== "ALL") {
    whereClause.priority = filters.priority;
  }

  if (filters?.status && filters.status !== "ALL") {
    whereClause.status = filters.status;
  }

  if (filters?.projectId && filters.projectId !== "ALL") {
    andClauses.push({
      list: {
        projectId: filters.projectId,
      },
    });
  }

  if (filters?.assignedToId && filters.assignedToId !== "ALL") {
    if (filters.assignedToId === "UNASSIGNED") {
      whereClause.assignedToId = null;
    } else {
      whereClause.assignedToId = filters.assignedToId;
    }
  }

  const now = new Date();
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);

  if (filters?.due === "TODAY") {
    whereClause.dueDate = { gte: startOfToday, lte: endOfToday };
  } else if (filters?.due === "OVERDUE") {
    whereClause.dueDate = { lt: now };
    whereClause.status = { not: "COMPLETED" };
  } else if (filters?.due === "UPCOMING") {
    whereClause.dueDate = { gt: endOfToday };
  } else if (filters?.due === "NO_DATE") {
    whereClause.dueDate = null;
  }

  if (andClauses.length > 0) {
    whereClause.AND = andClauses;
  }

  const tasks = await prisma.task.findMany({
    where: whereClause,
    include: {
      list: {
        include: {
          project: {
            select: {
              id: true,
              name: true,
            },
          },
        },
      },
      assignedTo: {
        select: {
          id: true,
          name: true,
        },
      },
    },
    orderBy: [{ dueDate: "asc" }, { priority: "desc" }, { createdAt: "desc" }],
  });

  const users = await prisma.user.findMany({
    where: {
      projectMembers: {
        some: { projectId: { in: accessibleProjectIds } },
      },
    },
    select: {
      id: true,
      name: true,
    },
    orderBy: {
      name: "asc",
    },
  });

  return {
    tasks: tasks.map((task) => ({
      ...task,
      project: task.list.project,
    })),
    projects,
    users,
  };
}
