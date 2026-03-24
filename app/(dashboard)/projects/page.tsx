import { getProjects } from "@/actions/projects";
import { ProjectGrid } from "@/components/projects/project-grid";

export default async function ProjectsPage() {
  const projects = await getProjects();

  return <ProjectGrid projects={projects} />;
}
