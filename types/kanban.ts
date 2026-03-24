import { Prisma } from "@/lib/generated/prisma/client";

export type KanbanTask = Prisma.TaskGetPayload<{
  include: {
    assignedTo: {
      select: { id: true; name: true; email: true };
    };
    comments: {
      include: {
        user: {
          select: { id: true; name: true; email: true };
        };
      };
    };
    history: {
      include: {
        changedBy: {
          select: { id: true; name: true; email: true };
        };
      };
    };
  };
}>;

export type KanbanList = Prisma.TaskListGetPayload<{
  include: {
    tasks: {
      include: {
        assignedTo: {
          select: { id: true; name: true; email: true };
        };
        comments: {
          include: {
            user: {
              select: { id: true; name: true; email: true };
            };
          };
        };
        history: {
          include: {
            changedBy: {
              select: { id: true; name: true; email: true };
            };
          };
        };
      };
    };
  };
}>;

export type KanbanProject = Prisma.ProjectGetPayload<{
  include: {
    taskLists: {
      include: {
        tasks: {
          include: {
            assignedTo: {
              select: { id: true; name: true; email: true };
            };
            comments: {
              include: {
                user: {
                  select: { id: true; name: true; email: true };
                };
              };
            };
            history: {
              include: {
                changedBy: {
                  select: { id: true; name: true; email: true };
                };
              };
            };
          };
        };
      };
    };
    members: {
      include: {
        user: {
          select: { id: true; name: true; email: true };
        };
      };
    };
  };
}> & {
  availableUsers: {
    id: string;
    name: string;
    email: string;
  }[];
};
