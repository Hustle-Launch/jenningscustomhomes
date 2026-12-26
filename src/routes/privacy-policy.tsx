import { createFileRoute } from "@tanstack/react-router";
import { ElementorPageView } from "@/components/ElementorPageView";
import privacyRaw from "@/content/elementor/pages/privacy-policy.json";
import { loadElementorDocument } from "@/lib/elementor-chrome";
import { buildRouteHead } from "@/lib/seo";

const privacyDoc = loadElementorDocument(privacyRaw);

export const Route = createFileRoute("/privacy-policy")({
  head: () => buildRouteHead("privacy-policy"),
  component: PrivacyPolicyPage,
});

function PrivacyPolicyPage() {
  return <ElementorPageView pageDoc={privacyDoc} pathname="/privacy-policy/" />;
}
