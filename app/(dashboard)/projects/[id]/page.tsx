import { getProject } from "@/actions/projects";
import { KanbanBoard } from "@/components/projects/kanban-board";
import { notFound } from "next/navigation";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CreateTaskDialog } from "@/components/projects/create-task-dialog";
import { ProjectMembersDialog } from "@/components/projects/project-members-dialog";
import { ProjectSettingsDialog } from "@/components/projects/project-settings-dialog";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { auth } from "@/auth";
import { format } from "date-fns";

interface ProjectPageProps {
  params: {
    id: string;
  };
}

export default async function ProjectPage({ params }: ProjectPageProps) {
  const { id } = await params;
  const session = await auth();
  const project = await getProject(id);

  if (!project) return notFound();

  const canManageMembers =
    session?.user?.id === project.createdById ||
    session?.user?.roles?.includes("ADMIN");
  const listOptions = project.taskLists.map((list) => ({
    id: list.id,
    name: list.name,
  }));
  const memberOptions = project.members.map((member) => member.user);
  const allTasks = project.taskLists.flatMap((list) =>
    list.tasks.map((task) => ({
      ...task,
      listName: list.name,
    })),
  );

  return (
    <div className="flex flex-col h-full bg-background">
      <div className="border-b px-6 py-4 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">{project.name}</h1>
          {project.description && (
            <p className="text-sm text-muted-foreground">
              {project.description}
            </p>
          )}
        </div>
        <div className="flex items-center gap-4">
          <div className="flex -space-x-2">
            {project.members.map((m) => (
              <Avatar
                key={m.userId}
                className="border-2 border-background h-8 w-8"
              >
                <AvatarFallback>{m.user.name.charAt(0)}</AvatarFallback>
              </Avatar>
            ))}
          </div>
          <ProjectMembersDialog
            projectId={project.id}
            ownerId={project.createdById}
            canManage={Boolean(canManageMembers)}
            members={project.members}
            availableUsers={project.availableUsers}
          />
          <ProjectSettingsDialog
            project={{
              id: project.id,
              name: project.name,
              description: project.description,
            }}
            canManage={Boolean(canManageMembers)}
          />
          <CreateTaskDialog
            projectId={project.id}
            lists={listOptions}
            members={memberOptions}
          />
        </div>
      </div>

      <div className="flex-1 p-6 h-full overflow-hidden">
        <Tabs defaultValue="board" className="h-full flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <TabsList>
              <TabsTrigger value="board">Board</TabsTrigger>
              <TabsTrigger value="list">List</TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="board" className="flex-1 h-full overflow-hidden">
            <KanbanBoard project={project} />
          </TabsContent>
          <TabsContent value="list">
            <div className="overflow-hidden rounded-xl border">
              <div className="grid grid-cols-[2fr_120px_140px_140px] gap-4 border-b px-4 py-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <div>Task</div>
                <div>Priority</div>
                <div>Column</div>
                <div>Due Date</div>
              </div>
              {allTasks.length === 0 ? (
                <div className="p-8 text-center text-sm text-muted-foreground">
                  No tasks in this project yet.
                </div>
              ) : (
                allTasks.map((task) => (
                  <div
                    key={task.id}
                    className="grid grid-cols-[2fr_120px_140px_140px] gap-4 border-b px-4 py-4 last:border-b-0"
                  >
                    <div>
                      <div className="font-medium">{task.title}</div>
                      {task.description && (
                        <div className="mt-1 text-sm text-muted-foreground line-clamp-2">
                          {task.description}
                        </div>
                      )}
                      <div className="mt-2 flex flex-wrap gap-2">
                        {task.assignedTo && (
                          <Badge variant="outline">{task.assignedTo.name}</Badge>
                        )}
                        <Badge variant="secondary">
                          {task._count.comments} comments
                        </Badge>
                      </div>
                    </div>
                    <div>
                      <Badge variant="outline">{task.priority}</Badge>
                    </div>
                    <div className="text-sm">{task.listName}</div>
                    <div className="text-sm text-muted-foreground">
                      {task.dueDate
                        ? format(new Date(task.dueDate), "PP")
                        : "No due date"}
                    </div>
                  </div>
                ))
              )}
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
