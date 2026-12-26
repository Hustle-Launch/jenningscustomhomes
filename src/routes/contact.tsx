import { createFileRoute } from "@tanstack/react-router";
import { ElementorPageView } from "@/components/ElementorPageView";
import contactRaw from "@/content/elementor/pages/contact.json";
import { loadElementorDocument } from "@/lib/elementor-chrome";
import { buildRouteHead } from "@/lib/seo";

const contactDoc = loadElementorDocument(contactRaw);

export const Route = createFileRoute("/contact")({
  head: () => buildRouteHead("contact"),
  component: ContactPage,
});

function ContactPage() {
  return <ElementorPageView pageDoc={contactDoc} pathname="/contact/" />;
}
