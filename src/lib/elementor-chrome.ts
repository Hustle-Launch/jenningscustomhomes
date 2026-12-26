import {
  type ElementorDocument,
  ElementorDocumentSchema,
  type ElementorKit,
  ElementorKitSchema,
} from "@hustle-launch/elementor-react";
import footerRaw from "../content/elementor/footer.json";
import headerRaw from "../content/elementor/header.json";
import kitRaw from "../content/elementor/kit.json";
import popupRaw from "../content/elementor/popup.json";

const isServer = typeof window === "undefined";

/**
 * Full Zod runtime validation runs on SSR & tests; client hydrates from already-SSR-validated
 * static JSON bundles to avoid main-thread TBT overhead on throttled mobile CPUs.
 */
export function loadElementorDocument(raw: unknown): ElementorDocument {
  return isServer ? ElementorDocumentSchema.parse(raw) : (raw as ElementorDocument);
}

export const jenningsKit: ElementorKit = isServer
  ? ElementorKitSchema.parse(kitRaw)
  : (kitRaw as unknown as ElementorKit);
export const jenningsHeader: ElementorDocument = loadElementorDocument(headerRaw);
export const jenningsFooter: ElementorDocument = loadElementorDocument(footerRaw);
export const jenningsPopup: ElementorDocument = loadElementorDocument(popupRaw);
