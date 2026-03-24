"use client";

import { useMemo, useState } from "react";
import { CreateProjectDialog } from "@/components/projects/create-project-dialog";
import { ProjectCard } from "@/components/projects/project-card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface ProjectGridProps {
  projects: {
    id: string;
    name: string;
    description: string | null;
    createdAt: Date;
    createdById?: string;
    _count: {
      tasks: number;
      members: number;
    };
  }[];
}

export function ProjectGrid({ projects }: ProjectGridProps) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("recent");

  const filteredProjects = useMemo(() => {
    const items = projects.filter((project) => {
      const haystack = `${project.name} ${project.description ?? ""}`.toLowerCase();
      return haystack.includes(query.toLowerCase());
    });

    return items.sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name);
      if (sort === "tasks") return b._count.tasks - a._count.tasks;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [projects, query, sort]);

  return (
    <div className="h-full flex-1 flex-col space-y-8 md:flex">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Projects</h2>
          <p className="text-muted-foreground">
            Manage your projects and collaborate with your team.
          </p>
        </div>
        <CreateProjectDialog />
      </div>

      <div className="grid gap-3 rounded-xl border bg-card p-4 md:grid-cols-[2fr_180px]">
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search by project name or description"
        />
        <Select value={sort} onValueChange={setSort}>
          <SelectTrigger>
            <SelectValue placeholder="Sort projects" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="recent">Most recent</SelectItem>
            <SelectItem value="name">Name</SelectItem>
            <SelectItem value="tasks">Most tasks</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {filteredProjects.length === 0 ? (
        <div className="flex h-[450px] shrink-0 items-center justify-center rounded-md border border-dashed">
          <div className="mx-auto flex max-w-[420px] flex-col items-center justify-center text-center">
            <h3 className="mt-4 text-lg font-semibold">No matching projects</h3>
            <p className="mb-4 mt-2 text-sm text-muted-foreground">
              Adjust your search or create a new project.
            </p>
            <CreateProjectDialog />
          </div>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filteredProjects.map((project) => (
            <ProjectCard key={project.id} project={project} />
          ))}
        </div>
      )}
    </div>
  );
}
