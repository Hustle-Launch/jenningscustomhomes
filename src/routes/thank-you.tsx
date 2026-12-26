import { createFileRoute } from "@tanstack/react-router";
import { ElementorPageView } from "@/components/ElementorPageView";
import thankYouRaw from "@/content/elementor/pages/thank-you.json";
import { loadElementorDocument } from "@/lib/elementor-chrome";
import { buildRouteHead } from "@/lib/seo";

const thankYouDoc = loadElementorDocument(thankYouRaw);

export const Route = createFileRoute("/thank-you")({
  head: () => buildRouteHead("thank-you"),
  component: ThankYouPage,
});

function ThankYouPage() {
  return <ElementorPageView pageDoc={thankYouDoc} pathname="/thank-you/" />;
}
