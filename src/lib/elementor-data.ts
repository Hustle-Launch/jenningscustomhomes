import { type ElementorDocument, ElementorDocumentSchema } from "@hustle-launch/elementor-react";
import aboutRaw from "../content/elementor/pages/about.json";
import blogRaw from "../content/elementor/pages/blog.json";
import builderProjectsRaw from "../content/elementor/pages/builder-projects.json";
import contactRaw from "../content/elementor/pages/contact.json";
import homeRaw from "../content/elementor/pages/home.json";
import processRaw from "../content/elementor/pages/home-building-process.json";
import privacyRaw from "../content/elementor/pages/privacy-policy.json";
import thankYouRaw from "../content/elementor/pages/thank-you.json";
import { jenningsFooter, jenningsHeader, jenningsKit, jenningsPopup } from "./elementor-chrome";

export { jenningsFooter, jenningsHeader, jenningsKit, jenningsPopup };

export const jenningsPages = {
  home: ElementorDocumentSchema.parse(homeRaw),
  about: ElementorDocumentSchema.parse(aboutRaw),
  "home-building-process": ElementorDocumentSchema.parse(processRaw),
  "builder-projects": ElementorDocumentSchema.parse(builderProjectsRaw),
  contact: ElementorDocumentSchema.parse(contactRaw),
  blog: ElementorDocumentSchema.parse(blogRaw),
  "privacy-policy": ElementorDocumentSchema.parse(privacyRaw),
  "thank-you": ElementorDocumentSchema.parse(thankYouRaw),
} as const;

export const allJenningsElementorDocuments: ElementorDocument[] = [
  jenningsHeader,
  jenningsFooter,
  jenningsPopup,
  ...Object.values(jenningsPages),
];
