import { createFileRoute } from "@tanstack/react-router";
import { ElementorPageView } from "@/components/ElementorPageView";
import processRaw from "@/content/elementor/pages/home-building-process.json";
import { loadElementorDocument } from "@/lib/elementor-chrome";
import { buildRouteHead } from "@/lib/seo";

const processDoc = loadElementorDocument(processRaw);

export const Route = createFileRoute("/home-building-process")({
  head: () => buildRouteHead("home-building-process"),
  component: ProcessPage,
});

function ProcessPage() {
  return <ElementorPageView pageDoc={processDoc} pathname="/home-building-process/" />;
}
