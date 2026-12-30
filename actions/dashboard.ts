"use server";

import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";

export async function getDashboardStats() {
  const session = await auth();
  if (!session?.user?.id) {
    redirect("/login");
  }

  const userId = session.user.id;

  const [
    totalProjects,
    taskStatusDistribution,
    overdueTasks,
    projectsWithLists,
    recentActivity,
  ] = await Promise.all([
    // 1. Total Projects
    prisma.project.count({
      where: {
        OR: [{ createdById: userId }, { members: { some: { userId } } }],
      },
    }),

    // 2. Task status distribution (also derives total and completed counts)
    prisma.task.groupBy({
      by: ["status"],
      where: { assignedToId: userId },
      _count: { status: true },
    }),

    // 3. Overdue Tasks
    prisma.task.count({
      where: {
        assignedToId: userId,
        status: { not: "COMPLETED" },
        dueDate: { lt: new Date() },
      },
    }),

    // 4. Projects with lists (to calculate velocity in JS)
    prisma.project.findMany({
      where: {
        OR: [{ createdById: userId }, { members: { some: { userId } } }],
      },
      include: {
        taskLists: {
          include: {
            _count: {
              select: { tasks: true },
            },
          },
        },
      },
      take: 10, // Limit to 10 for performance
      orderBy: { updatedAt: "desc" }, // Most recent active projects
    }),

    // 5. Recent Activity
    prisma.taskHistory.findMany({
      where: {
        task: {
          list: {
            project: {
              OR: [{ createdById: userId }, { members: { some: { userId } } }],
            },
          },
        },
      },
      take: 10,
      orderBy: { changedAt: "desc" },
      include: {
        task: {
          select: { title: true },
        },
        changedBy: {
          select: { name: true },
        },
      },
    }),
  ]);

  const totalTasks = taskStatusDistribution.reduce(
    (sum, item) => sum + item._count.status,
    0,
  );
  const completedTasks =
    taskStatusDistribution.find((item) => item.status === "COMPLETED")?._count
      .status ?? 0;

  // Process project data for chart
  const projectTaskCounts = projectsWithLists
    .map((project) => ({
      name: project.name,
      tasks: project.taskLists.reduce(
        (acc, list) => acc + list._count.tasks,
        0,
      ),
    }))
    .sort((a, b) => b.tasks - a.tasks)
    .slice(0, 5);

  return {
    totalProjects,
    totalTasks,
    completedTasks,
    overdueTasks,
    taskStatusDistribution: taskStatusDistribution.map((item) => ({
      name: item.status,
      value: item._count.status,
    })),
    projectTaskCounts,
    recentActivity,
  };
}

export async function getDashboardQuickTaskOptions() {
  const session = await auth();
  if (!session?.user?.id) {
    redirect("/login");
  }

  return prisma.project.findMany({
    where: {
      OR: [
        { createdById: session.user.id },
        { members: { some: { userId: session.user.id } } },
      ],
    },
    include: {
      taskLists: {
        select: {
          id: true,
          name: true,
        },
        orderBy: { name: "asc" },
      },
      members: {
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
      },
    },
    orderBy: { updatedAt: "desc" },
  });
}
