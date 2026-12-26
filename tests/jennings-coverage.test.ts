import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import {
  createDefaultRegistry,
  ElementorDocumentRenderer,
  type ElementorElement,
  type UnknownWidgetEvent,
} from "@hustle-launch/elementor-react";
import { generateCoverageReport } from "@hustle-launch/elementor-react/coverage";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import mediaDimsRaw from "../src/content/media-dims.json";
import {
  allJenningsElementorDocuments,
  jenningsKit,
  jenningsPages,
} from "../src/lib/elementor-data";
import { resolveJenningsHref, resolveJenningsMedia } from "../src/lib/media-manifest";
import { ROUTE_SEO } from "../src/lib/seo";

const ROOT = path.resolve(import.meta.dir, "..");
const MAX_CF_ASSET_BYTES = 20 * 1024 * 1024;

describe("Jennings Custom Homes — Elementor JSON parity, coverage & zero-hotlink gates", () => {
  test("100% widget coverage across all 11 deduplicated documents (14/14 types, 111/111 instances)", () => {
    const registry = createDefaultRegistry();
    const report = generateCoverageReport(allJenningsElementorDocuments, registry);

    expect(report.documentsAnalyzed).toBe(11);
    expect(report.uniqueWidgetTypes).toBe(14);
    expect(report.implementedTypes).toBe(14);
    expect(report.totalInstances).toBe(111);
    expect(report.implementedInstances).toBe(111);
    expect(report.typeCoveragePercent).toBe(100);
    expect(report.instanceCoveragePercent).toBe(100);
    expect(report.schemaFallbackInstances).toBe(0);
    expect(report.unregisteredInstances).toBe(0);
    expect(report.nonImplementedLocations).toHaveLength(0);
  });

  test("Zero wp-content/uploads or gravatar.com hotlinks and zero unknown-widget runtime events in SSR", () => {
    const registry = createDefaultRegistry();
    const unknownEvents: UnknownWidgetEvent[] = [];

    for (const doc of allJenningsElementorDocuments) {
      const serialized = JSON.stringify(doc);
      expect(serialized).not.toContain("wp-content/uploads");
      expect(serialized).not.toContain("gravatar.com");

      const html = renderToStaticMarkup(
        createElement(ElementorDocumentRenderer, {
          document: doc,
          kit: jenningsKit,
          registry,
          pathname: doc.slug === "home" ? "/" : `/${doc.slug}/`,
          emitKitStyles: true,
          resolveHref: resolveJenningsHref,
          resolveMedia: resolveJenningsMedia,
          onUnknownWidget: (ev) => unknownEvents.push(ev),
        }),
      );
      expect(html).not.toContain("wp-content/uploads");
      expect(html).not.toContain("gravatar.com");
      expect(html).not.toContain('data-elementor-fallback="');
    }
    expect(unknownEvents).toHaveLength(0);
  });

  test("Every referenced local /images/ media path, media-dims tier, and OG image exists under 20 MiB", () => {
    const referenced = new Set<string>();
    const scanText = (text: string) => {
      for (const m of text.matchAll(/\/images\/[^"'\s)\\,]+/g)) {
        referenced.add(decodeURI(m[0]));
      }
    };

    for (const doc of allJenningsElementorDocuments) {
      scanText(JSON.stringify(doc));
    }
    for (const record of Object.values(
      mediaDimsRaw as Record<string, Record<string, { file?: string }>>,
    )) {
      for (const tier of Object.values(record)) {
        if (tier?.file) referenced.add(decodeURI(tier.file));
      }
    }
    for (const seo of Object.values(ROUTE_SEO)) {
      if (seo.ogImage) referenced.add(decodeURI(seo.ogImage));
    }
    expect(referenced.size).toBeGreaterThan(400);

    for (const relPath of referenced) {
      const fullPath = path.join(ROOT, "public", relPath);
      expect(existsSync(fullPath)).toBe(true);
      expect(statSync(fullPath).size).toBeLessThan(MAX_CF_ASSET_BYTES);
    }

    // Verify all files under public/ stay under 20 MiB
    const walkPublic = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walkPublic(full);
        else expect(statSync(full).size).toBeLessThan(MAX_CF_ASSET_BYTES);
      }
    };
    walkPublic(path.join(ROOT, "public"));
  });

  test("Hero LCP promotion, Projects 6 categories, Process shape dividers, and coverage report counts", () => {
    const findById = (els: ElementorElement[], id: string): ElementorElement | undefined => {
      for (const el of els) {
        if (el.id === id) return el;
        const found = findById(el.elements, id);
        if (found) return found;
      }
      return undefined;
    };

    const hero = findById(jenningsPages.home.elements, "1930e38");
    expect(hero?.elType).toBe("container");
    expect(hero?.elType === "container" && hero.settings.promote_hero_image).toBe(true);

    const processHero = findById(jenningsPages["home-building-process"].elements, "f2007be");
    expect(processHero?.elType).toBe("container");
    expect(processHero?.elType === "container" && processHero.settings.promote_hero_image).toBe(
      true,
    );

    const registry = createDefaultRegistry();
    const homeHtml = renderToStaticMarkup(
      createElement(ElementorDocumentRenderer, {
        document: jenningsPages.home,
        kit: jenningsKit,
        registry,
        pathname: "/",
        emitKitStyles: true,
        resolveHref: resolveJenningsHref,
        resolveMedia: resolveJenningsMedia,
      }),
    );
    expect(homeHtml).toContain('fetchPriority="high"');
    expect(homeHtml).toContain('loading="eager"');
    expect(homeHtml).toContain("srcSet=");
    expect(homeHtml).toContain('<main id="main-content"');

    const processHtml = renderToStaticMarkup(
      createElement(ElementorDocumentRenderer, {
        document: jenningsPages["home-building-process"],
        kit: jenningsKit,
        registry,
        pathname: "/home-building-process/",
        resolveHref: resolveJenningsHref,
        resolveMedia: resolveJenningsMedia,
      }),
    );
    expect(processHtml).toContain('fetchPriority="high"');
    expect(processHtml).toContain('loading="eager"');
    expect(processHtml).toContain("srcSet=");
    expect(processHtml).toContain('data-shape="triangle-asymmetrical"');

    // Assert zero duplicate DOM IDs across header + footer + popup + every page
    const combinedChromeHtml = [
      jenningsPages.home,
      ...allJenningsElementorDocuments.filter((d) => d.docType !== "wp-page"),
    ]
      .map((doc) =>
        renderToStaticMarkup(
          createElement(ElementorDocumentRenderer, {
            document: doc,
            kit: jenningsKit,
            registry,
            pathname: "/",
            resolveHref: resolveJenningsHref,
            resolveMedia: resolveJenningsMedia,
          }),
        ),
      )
      .join("\n");
    const ids = [...combinedChromeHtml.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    const dupes = ids.filter((id, idx) => ids.indexOf(id) !== idx);
    expect(dupes).toEqual([]);

    const galleryWidget = findById(jenningsPages["builder-projects"].elements, "5fa217f");
    expect(galleryWidget?.elType).toBe("widget");
    if (galleryWidget?.elType === "widget") {
      expect(galleryWidget.settings.gallery_type).toBe("multiple");
      const cats = galleryWidget.settings.gallery_categories as Array<{
        id: string;
        title: string;
      }>;
      expect(cats.length).toBe(6);
    }

    // Verify no static public/sitemap.xml shadows dynamic sitemap route
    expect(existsSync(path.join(ROOT, "public/sitemap.xml"))).toBe(false);
    const reportMd = readFileSync(path.join(ROOT, "docs/WIDGET-COVERAGE-REPORT.md"), "utf8");
    expect(reportMd).toContain("14/14 implemented (100%) — 0 schema-fallback, 0 unregistered");
    expect(reportMd).toContain("111/111 implemented (100%) — 0 schema-fallback, 0 unregistered");
  });
});
