import { createFileRoute } from "@tanstack/react-router";
import { ElementorPageView } from "@/components/ElementorPageView";
import aboutRaw from "@/content/elementor/pages/about.json";
import { loadElementorDocument } from "@/lib/elementor-chrome";
import { buildRouteHead } from "@/lib/seo";

const aboutDoc = loadElementorDocument(aboutRaw);

export const Route = createFileRoute("/about")({
  head: () => buildRouteHead("about"),
  component: AboutPage,
});

function AboutPage() {
  return <ElementorPageView pageDoc={aboutDoc} pathname="/about/" />;
}
