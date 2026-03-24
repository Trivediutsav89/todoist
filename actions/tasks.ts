"use server";

import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { Prisma, Priority, TaskStatus } from "@/lib/generated/prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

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
  roles?: string[],
) {
  return (
    project.createdById === userId ||
    project.members.some((member) => member.userId === userId) ||
    roles?.includes("ADMIN")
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
    listId: formData.get("listId") as string,
    projectId: formData.get("projectId") as string,
    title: formData.get("title") as string,
    description: formData.get("description") as string,
    priority: formData.get("priority") as Priority,
    dueDate: formData.get("dueDate") as string,
    assignedToId: formData.get("assignedToId") as string,
  };

  const parsed = createTaskSchema.safeParse(raw);
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const project = await getProjectAccess(parsed.data.projectId);
  if (!project) return { error: "Project not found" };
  if (!canAccessProject(project, user.id, user.roles)) {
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
    const task = await prisma.task.create({
      data: {
        listId: parsed.data.listId,
        title: parsed.data.title,
        description: parsed.data.description || null,
        priority: parsed.data.priority,
        status: inferStatusFromListName(list.name),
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
  if (!project || !canAccessProject(project, user.id, user.roles)) {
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
    historyEntries.push({
      taskId: id,
      changedById: user.id,
      changeType: "MOVED",
      oldValue: task.list.name,
      newValue: nextListId,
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

export async function moveTask(
  taskId: string,
  newListId: string,
  projectId: string,
) {
  return updateTask(taskId, projectId, { listId: newListId });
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
  if (!project || !canAccessProject(project, user.id, user.roles)) {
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
  if (!project || !canAccessProject(project, user.id, user.roles)) {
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

export async function getWorkspaceTasks(filters?: {
  query?: string;
  priority?: Priority | "ALL";
  status?: TaskStatus | "ALL";
  projectId?: string | "ALL";
  assignedToId?: string | "ALL" | "UNASSIGNED";
  due?: "ALL" | "TODAY" | "OVERDUE" | "UPCOMING" | "NO_DATE";
}) {
  const user = await requireSessionUser();

  const memberships = await prisma.projectMember.findMany({
    where: { userId: user.id },
    select: { projectId: true },
  });

  const accessibleProjectIds = new Set(memberships.map((membership) => membership.projectId));

  const andClauses: Prisma.TaskWhereInput[] = [];

  const whereClause: Prisma.TaskWhereInput = {
    OR: [
      { assignedToId: user.id },
      {
        list: {
          projectId: {
            in: Array.from(accessibleProjectIds),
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
          email: true,
        },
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
    orderBy: [{ dueDate: "asc" }, { priority: "desc" }, { createdAt: "desc" }],
  });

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

  const users = await prisma.user.findMany({
    where: {
      OR: [
        { projectMembers: { some: { projectId: { in: Array.from(accessibleProjectIds) } } } },
        { assignedTasks: { some: { list: { projectId: { in: Array.from(accessibleProjectIds) } } } } },
      ],
    },
    select: {
      id: true,
      name: true,
      email: true,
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
