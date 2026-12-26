import { createFileRoute } from "@tanstack/react-router";
import { ElementorPageView } from "@/components/ElementorPageView";
import blogRaw from "@/content/elementor/pages/blog.json";
import { loadElementorDocument } from "@/lib/elementor-chrome";
import { buildRouteHead } from "@/lib/seo";

const blogDoc = loadElementorDocument(blogRaw);

export const Route = createFileRoute("/blog")({
  head: () => buildRouteHead("blog"),
  component: BlogPage,
});

function BlogPage() {
  return <ElementorPageView pageDoc={blogDoc} pathname="/blog/" />;
}
