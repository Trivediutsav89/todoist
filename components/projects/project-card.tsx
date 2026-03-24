import Link from "next/link";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

import { CalendarDays, CheckSquare, Users } from "lucide-react";
import { formatDistanceToNow } from "date-fns";

interface ProjectCardProps {
  project: {
    id: string;
    name: string;
    description: string | null;
    createdAt: Date;
    _count: {
      tasks: number;
      members: number;
    };
  };
}

export function ProjectCard({ project }: ProjectCardProps) {
  // Mock progress for now as we don't fetch completed count in list view yet
  // Or we update getProjects to include it?
  // Let's just show task count for now.

  return (
    <Card className="flex flex-col">
      <CardHeader>
        <div className="flex items-start justify-between gap-4">
          <CardTitle className="text-lg font-semibold leading-tight">{project.name}</CardTitle>
          <Badge variant="secondary" className="shrink-0">
            Active
          </Badge>
        </div>
        <CardDescription className="line-clamp-3 min-h-[40px] pt-1">
          {project.description || "No description"}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex-1">
        <div className="flex items-center space-x-4 text-sm text-muted-foreground">
          <div className="flex items-center">
            <CheckSquare className="mr-1 h-3 w-3" />
            {project._count.tasks} Tasks
          </div>
          <div className="flex items-center">
            <Users className="mr-1 h-3 w-3" />
            {project._count.members} Members
          </div>
        </div>
        <div className="mt-4 space-y-2">
          {/* Progress placeholder if needed */}
        </div>
      </CardContent>
      <CardFooter className="border-t bg-muted/50 p-4">
        <div className="flex w-full items-center justify-between">
          <div className="flex items-center text-xs text-muted-foreground">
            <CalendarDays className="mr-1 h-3.5 w-3.5" />
            {formatDistanceToNow(new Date(project.createdAt), {
              addSuffix: true,
            })}
          </div>
          <Button asChild variant="secondary" className="hover:bg-primary hover:text-primary-foreground transition-colors group">
            <Link href={`/projects/${project.id}`}>
              View
              <span className="ml-1 opacity-0 -translate-x-2 transition-all group-hover:opacity-100 group-hover:translate-x-0">
                →
              </span>
            </Link>
          </Button>
        </div>
      </CardFooter>
    </Card>
  );
}
