import { createFileRoute } from "@tanstack/react-router";
import { ElementorPageView } from "@/components/ElementorPageView";
import projectsRaw from "@/content/elementor/pages/builder-projects.json";
import { loadElementorDocument } from "@/lib/elementor-chrome";
import { buildRouteHead } from "@/lib/seo";

const projectsDoc = loadElementorDocument(projectsRaw);

export const Route = createFileRoute("/builder-projects")({
  head: () => buildRouteHead("builder-projects"),
  component: ProjectsPage,
});

function ProjectsPage() {
  return <ElementorPageView pageDoc={projectsDoc} pathname="/builder-projects/" />;
}
