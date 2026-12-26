/**
 * Typed TypeScript extraction CLI for Jennings Custom Homes.
 * Emits pure Zod-validated Elementor JSON data (`src/content/elementor/*.json`),
 * build-time video byte lengths (`src/content/video-sizes.json`),
 * and the coverage report (`docs/WIDGET-COVERAGE-REPORT.md`).
 *
 * NOTE: Never generates `.tsx` page files or `.mjs` scripts.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  createDefaultRegistry,
  type ElementorDocument,
  ElementorDocumentSchema,
  type ElementorElement,
  ElementorKitSchema,
  isKnownWidgetType,
  WidgetSchemas,
} from "@hustle-launch/elementor-react";
import {
  formatCoverageReportMarkdown,
  generateCoverageReport,
} from "@hustle-launch/elementor-react/coverage";
import {
  extractDocumentsFromLiveDom,
  parseKitFromCss,
} from "@hustle-launch/elementor-react/extract";
import { resolveJenningsHref, resolveJenningsMediaUrl } from "../lib/media-manifest";

const ROOT = path.resolve(import.meta.dir, "../..");
const LIVE_ORIGIN = "https://www.jenningscustomhomes.com";
const LIVE_DIR = "/tmp/jennings-live";
const OUT_DIR = path.join(ROOT, "src/content/elementor");
const PAGES_DIR = path.join(OUT_DIR, "pages");

const LIVE_PAGES: Array<{
  slug: string;
  path: string;
  htmlFile: string;
  wpPostId: number;
  title: string;
}> = [
  { slug: "home", path: "/", htmlFile: "home.html", wpPostId: 2, title: "Home" },
  { slug: "about", path: "/about/", htmlFile: "about.html", wpPostId: 236, title: "About" },
  {
    slug: "home-building-process",
    path: "/home-building-process/",
    htmlFile: "home-building-process.html",
    wpPostId: 272,
    title: "Process",
  },
  {
    slug: "builder-projects",
    path: "/builder-projects/",
    htmlFile: "builder-projects.html",
    wpPostId: 291,
    title: "Projects",
  },
  { slug: "contact", path: "/contact/", htmlFile: "contact.html", wpPostId: 269, title: "Contact" },
  { slug: "blog", path: "/blog/", htmlFile: "blog.html", wpPostId: 13, title: "Blog" },
  {
    slug: "privacy-policy",
    path: "/privacy-policy/",
    htmlFile: "privacy-policy.html",
    wpPostId: 11,
    title: "Privacy Policy",
  },
  {
    slug: "thank-you",
    path: "/thank-you/",
    htmlFile: "thank-you.html",
    wpPostId: 387,
    title: "Thank You",
  },
];

const POST_CSS_IDS = [4, 17, 33, 369, 2, 236, 269, 272, 291, 387];

async function readOrFetch(cachePath: string, url: string): Promise<string> {
  if (existsSync(cachePath)) {
    return readFileSync(cachePath, "utf8");
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch ${url}: HTTP ${res.status}`);
  const text = await res.text();
  mkdirSync(path.dirname(cachePath), { recursive: true });
  writeFileSync(cachePath, text);
  return text;
}

/**
 * Apply minimal Jennings site-level patches outside the reusable package:
 * 1. Promote above-the-fold hero slideshow containers (`1930e38` on Home, `f2007be` on Process) for eager LCP
 * 2. Strip dead `rawHtml` only from widgets implemented in the registry to keep client JSON lean
 * 3. Assign `<main id="main-content">` on Home's body container (`4d6c90a`) so canvas `<header>`/`<footer>` stay sibling landmarks
 * 4. Deduplicate header `id="phone"`, wire live phone `tel:+18287432307` on footer Call button, mark required Email placeholder (`*`)
 * 5. Remove empty raw WP JSON-LD (clean LocalBusiness/HomeAndConstructionBusiness JSON-LD is emitted by src/lib/seo.ts)
 */
function applyJenningsDocumentPatches(
  doc: ElementorDocument,
  implementedTypes: Set<string>,
): ElementorDocument {
  const patchElement = (
    el: ElementorElement,
    topLevelIndex: number | null,
    insideFirstTopLevel: boolean,
  ): ElementorElement => {
    // Promote above-the-fold hero container on pages (first top-level or its first nested slideshow/image container)
    if (
      doc.docType === "wp-page" &&
      el.elType === "container" &&
      (el.id === "1930e38" ||
        el.id === "f2007be" ||
        ((topLevelIndex === 0 || insideFirstTopLevel) &&
          (el.settings.background_image?.url ||
            (el.settings.background_background === "slideshow" &&
              (el.settings.background_slideshow_gallery?.length ?? 0) > 0))))
    ) {
      el.settings.promote_hero_image = true;
    }

    // On Home canvas template, render the main content section (4d6c90a) as `<main id="main-content">`
    // so embedded `<header>` (inside hero 1930e38) and `<footer>` (inside 654ea98) remain top-level landmarks
    if (doc.documentId === "wp-page:2" && el.elType === "container" && el.id === "4d6c90a") {
      el.settings.html_tag = "main";
      el.settings._element_id = "main-content";
    }

    // Deduplicate button DOM IDs across header, footer, and mobile popup drawer
    if (el.elType === "widget" && el.widgetType === "button") {
      const linkUrl =
        typeof el.settings.link === "object" && el.settings.link !== null
          ? String((el.settings.link as { url?: string }).url ?? "")
          : "";
      if (
        doc.docType === "header" &&
        el.settings.button_css_id === "phone" &&
        !linkUrl.startsWith("tel:")
      ) {
        delete el.settings.button_css_id;
      }
      if (
        doc.docType === "footer" &&
        el.settings.button_css_id === "phone-footer" &&
        !linkUrl.startsWith("tel:") &&
        el.id !== "163e32b"
      ) {
        delete el.settings.button_css_id;
      }
      if (doc.docType === "popup" && el.settings.button_css_id) {
        delete el.settings.button_css_id;
      }
    }

    // Wire Jennings published phone number on footer Call button (`163e32b`, empty href on live WP)
    if (
      doc.docType === "footer" &&
      el.elType === "widget" &&
      el.widgetType === "button" &&
      el.id === "163e32b"
    ) {
      el.settings.link = { url: "tel:+18287432307" };
    }

    // Add visible required indicator (*) to sr-only-labeled Email input placeholder in footer form (WCAG 3.3.2)
    if (
      doc.docType === "footer" &&
      el.elType === "widget" &&
      el.widgetType === "form" &&
      Array.isArray(el.settings.form_fields)
    ) {
      el.settings.form_fields = el.settings.form_fields.map((field) => {
        if (
          field &&
          typeof field === "object" &&
          (field as { required?: unknown }).required &&
          typeof (field as { placeholder?: unknown }).placeholder === "string" &&
          !(field as { placeholder: string }).placeholder.includes("*")
        ) {
          return {
            ...(field as Record<string, unknown>),
            placeholder: `${(field as { placeholder: string }).placeholder} *`,
          };
        }
        return field;
      });
    }

    // Strip dead rawHtml only on implemented widgets whose settings pass schema validation
    if (
      el.elType === "widget" &&
      el.rawHtml &&
      implementedTypes.has(el.widgetType) &&
      (!isKnownWidgetType(el.widgetType) ||
        WidgetSchemas[el.widgetType].safeParse(el.settings).success)
    ) {
      delete el.rawHtml;
    }

    const childInsideFirst = topLevelIndex === 0;
    el.elements = el.elements.map((child) => patchElement(child, null, childInsideFirst));
    return el;
  };

  doc.elements = doc.elements.map((el, idx) => patchElement(el, idx, false));

  if (doc.seo.jsonLd) {
    delete doc.seo.jsonLd;
  }

  return ElementorDocumentSchema.parse(doc);
}

/**
 * Wrap non-Elementor WordPress pages (e.g. `/privacy-policy/`, `/blog/`) in canonical
 * `ElementorDocument` JSON so every route renders through `<ElementorDocumentRenderer />`
 * with zero `.tsx` codegen and exact live-site content parity.
 */
function buildStandardWpPageDocument(
  page: (typeof LIVE_PAGES)[number],
  html: string,
): ElementorDocument {
  const mainMatch = html.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
  const mainHtml = mainMatch?.[1] ?? "";
  const titleMatch = mainHtml.match(/<h1[^>]*class="entry-title"[^>]*>([\s\S]*?)<\/h1>/i);
  const contentMatch = mainHtml.match(/<div[^>]*class="page-content"[^>]*>([\s\S]*?)<\/div>/i);
  const h1Text = (titleMatch?.[1] ?? page.title).trim();
  const bodyHtml = (contentMatch?.[1] ?? "").trim();

  const widgets: ElementorElement[] = [
    {
      id: `${page.slug}_h1`,
      elType: "widget",
      widgetType: "heading",
      skin: "default",
      settings: {
        title: h1Text,
        header_size: "h1",
      },
      cssClasses: ["elementor-widget", "elementor-widget-heading"],
      scopedCss: [],
      elements: [],
    },
  ];

  if (bodyHtml) {
    widgets.push({
      id: `${page.slug}_body`,
      elType: "widget",
      widgetType: "text-editor",
      skin: "default",
      settings: {
        editor: bodyHtml,
      },
      cssClasses: ["elementor-widget", "elementor-widget-text-editor"],
      scopedCss: [],
      elements: [],
    });
  }

  return ElementorDocumentSchema.parse({
    documentId: `wp-page:${page.wpPostId}`,
    postId: page.wpPostId,
    slug: page.slug,
    title: page.title,
    docType: "wp-page",
    kitId: 4,
    sourceMode: "live-dom",
    pageSettings: { template: "default" },
    seo: {
      title: `${page.title} – Jennings Custom Homes`,
      description: "",
      sourcePlugin: "live-dom",
    },
    elements: [
      {
        id: `${page.slug}_container`,
        elType: "container",
        isInner: false,
        settings: {
          content_width: "boxed",
          container_type: "flex",
        },
        cssClasses: ["e-con", "e-flex", "e-con-boxed", "e-parent", "wp-standard-page"],
        scopedCss: [
          {
            selector: `[data-el-id="${page.slug}_container"]`,
            declarations:
              "--padding-top:1em;--padding-bottom:1em;--padding-left:10px;--padding-right:10px;--gap:0.5em",
          },
        ],
        elements: widgets,
      },
    ],
    scopedCss: [],
  });
}

mkdirSync(PAGES_DIR, { recursive: true });

// 1. Parse Elementor Kit (post-4.css)
const kitCss = await readOrFetch(
  path.join(LIVE_DIR, "css/post-4.css"),
  `${LIVE_ORIGIN}/wp-content/uploads/elementor/css/post-4.css`,
);
const parsedKit = parseKitFromCss(4, kitCss);
const kit = ElementorKitSchema.parse({
  ...parsedKit,
  body_font_family:
    '"Helvetica Neue", Helvetica, Arial, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  heading_font_family: 'Georgia, "Times New Roman", Times, serif',
  link_font_family:
    '"Helvetica Neue", Helvetica, Arial, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  button_text_color: "#FFFFFF",
  button_background_color: "var(--e-global-color-accent)",
  button_hover_background_color: "var(--e-global-color-907e796)",
  button_border_radius: "0px",
  button_padding: "1em 2em",
});
writeFileSync(path.join(OUT_DIR, "kit.json"), `${JSON.stringify(kit, null, 2)}\n`);

// 2. Load all post-*.css files
const cssByPostId: Record<number, string> = {};
for (const id of POST_CSS_IDS) {
  cssByPostId[id] = await readOrFetch(
    path.join(LIVE_DIR, `css/post-${id}.css`),
    `${LIVE_ORIGIN}/wp-content/uploads/elementor/css/post-${id}.css`,
  );
}

// 3. Extract all pages + shared Theme Builder templates
const registry = createDefaultRegistry();
const implementedTypes = new Set(Object.keys(registry));
const allDocsById = new Map<string, ElementorDocument>();
const pageDocs: Record<string, ElementorDocument> = {};

for (const page of LIVE_PAGES) {
  const html = await readOrFetch(path.join(LIVE_DIR, page.htmlFile), `${LIVE_ORIGIN}${page.path}`);
  const docs = extractDocumentsFromLiveDom({
    slug: page.slug,
    html,
    cssByPostId,
    kitId: 4,
    resolveMediaUrl: resolveJenningsMediaUrl,
    resolveHref: resolveJenningsHref,
  });

  let foundPageDoc = false;
  for (const rawDoc of docs) {
    const doc = applyJenningsDocumentPatches(rawDoc, implementedTypes);
    if (doc.docType === "wp-page" || doc.docType === "landing-page" || doc.docType === "wp-post") {
      pageDocs[page.slug] = doc;
      allDocsById.set(doc.documentId, doc);
      foundPageDoc = true;
    } else if (!allDocsById.has(doc.documentId)) {
      allDocsById.set(doc.documentId, doc);
    }
  }

  if (!foundPageDoc) {
    const fallbackDoc = buildStandardWpPageDocument(page, html);
    pageDocs[page.slug] = fallbackDoc;
    allDocsById.set(fallbackDoc.documentId, fallbackDoc);
  }
}

// Write shared templates
for (const doc of allDocsById.values()) {
  if (doc.docType === "header") {
    writeFileSync(path.join(OUT_DIR, "header.json"), `${JSON.stringify(doc, null, 2)}\n`);
  } else if (doc.docType === "footer") {
    writeFileSync(path.join(OUT_DIR, "footer.json"), `${JSON.stringify(doc, null, 2)}\n`);
  } else if (doc.docType === "popup") {
    writeFileSync(path.join(OUT_DIR, "popup.json"), `${JSON.stringify(doc, null, 2)}\n`);
  }
}

// Write page JSON documents
for (const [slug, doc] of Object.entries(pageDocs)) {
  writeFileSync(path.join(PAGES_DIR, `${slug}.json`), `${JSON.stringify(doc, null, 2)}\n`);
}

// 4. Write build-time video byte-size manifest (empty for Jennings, preserves standard server.ts contract)
const videosDir = path.join(ROOT, "public/videos");
const videoSizes: Record<string, number> = {};
if (existsSync(videosDir)) {
  for (const name of readdirSync(videosDir).sort()) {
    const full = path.join(videosDir, name);
    if (statSync(full).isFile()) {
      videoSizes[`/videos/${name}`] = statSync(full).size;
    }
  }
}
writeFileSync(
  path.join(ROOT, "src/content/video-sizes.json"),
  `${JSON.stringify(videoSizes, null, 2)}\n`,
);

// 5. Generate 3-tier Widget Coverage Report (with per-document breakdown)
const report = generateCoverageReport([...allDocsById.values()], registry);
const markdown = formatCoverageReportMarkdown(report);
writeFileSync(path.join(ROOT, "docs/WIDGET-COVERAGE-REPORT.md"), `${markdown}\n`);

console.log(
  `Extracted Kit + ${allDocsById.size} deduplicated Elementor documents (${Object.keys(pageDocs).length} pages) + ${Object.keys(videoSizes).length} video byte lengths.`,
);
console.log(
  `Widget coverage: ${report.implementedTypes}/${report.uniqueWidgetTypes} types (${report.typeCoveragePercent}%), ${report.implementedInstances}/${report.totalInstances} instances (${report.instanceCoveragePercent}%), schema-fallback=${report.schemaFallbackInstances}, unregistered=${report.unregisteredInstances}`,
);
if (report.nonImplementedLocations.length > 0) {
  console.log(
    "Non-implemented locations:",
    JSON.stringify(report.nonImplementedLocations, null, 2),
  );
}
