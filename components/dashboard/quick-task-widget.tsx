"use client";

import { useMemo, useState } from "react";
import { CreateTaskDialog } from "@/components/projects/create-task-dialog";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Plus } from "lucide-react";

interface QuickTaskWidgetProps {
  projects: {
    id: string;
    name: string;
    taskLists: { id: string; name: string }[];
    members: {
      user: { id: string; name: string; email: string };
    }[];
  }[];
}

export function QuickTaskWidget({ projects }: QuickTaskWidgetProps) {
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");

  const selectedProject = useMemo(
    () => projects.find((project) => project.id === projectId) ?? projects[0],
    [projectId, projects],
  );

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <div>
          <CardTitle>Quick Task Creation</CardTitle>
          <CardDescription>Create a task without leaving the dashboard.</CardDescription>
        </div>
        {selectedProject && (
          <CreateTaskDialog
            projectId={selectedProject.id}
            lists={selectedProject.taskLists}
            members={selectedProject.members.map((member) => member.user)}
            trigger={
              <Button>
                <Plus className="mr-2 h-4 w-4" />
                New Task
              </Button>
            }
          />
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        {projects.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Create or join a project to start adding tasks.
          </p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              Select a project context for your next task.
            </p>
            <div className="flex flex-wrap gap-2">
              {projects.map((project) => (
                <Button
                  key={project.id}
                  variant={project.id === selectedProject?.id ? "default" : "outline"}
                  size="sm"
                  onClick={() => setProjectId(project.id)}
                >
                  {project.name}
                </Button>
              ))}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
