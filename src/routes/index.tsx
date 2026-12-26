import { createFileRoute } from "@tanstack/react-router";
import { ElementorPageView } from "@/components/ElementorPageView";
import homeRaw from "@/content/elementor/pages/home.json";
import { loadElementorDocument } from "@/lib/elementor-chrome";
import { buildRouteHead } from "@/lib/seo";

const homeDoc = loadElementorDocument(homeRaw);

export const Route = createFileRoute("/")({
  head: () => buildRouteHead("home"),
  component: HomePage,
});

function HomePage() {
  return <ElementorPageView pageDoc={homeDoc} pathname="/" />;
}
