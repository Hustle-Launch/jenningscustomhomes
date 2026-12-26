import type { WidgetRegistry } from "./registry/types";
import type { ElementorDocument, ElementorElement } from "./schemas/document";
import { isKnownWidgetType, WidgetSchemas } from "./schemas/widgets";

export type CoverageTier = "implemented" | "schema-fallback" | "unregistered";

export interface WidgetTypeCoverageRow {
  widgetType: string;
  tier: CoverageTier;
  instances: number;
  implementedCount: number;
  schemaFallbackCount: number;
  unregisteredCount: number;
  skins: string[];
  documents: string[];
}

export interface UnimplementedWidgetLocation {
  documentId: string;
  slug: string;
  elementId: string;
  widgetType: string;
  skin: string;
  tier: "schema-fallback" | "unregistered";
  hasRawHtml: boolean;
}

export interface CoverageReport {
  documentsAnalyzed: number;
  uniqueWidgetTypes: number;
  implementedTypes: number;
  schemaFallbackTypes: number;
  unregisteredTypes: number;
  typeCoveragePercent: number;
  totalInstances: number;
  implementedInstances: number;
  schemaFallbackInstances: number;
  unregisteredInstances: number;
  instanceCoveragePercent: number;
  byWidgetType: WidgetTypeCoverageRow[];
  nonImplementedLocations: UnimplementedWidgetLocation[];
  byDocument: Array<{
    documentId: string;
    slug: string;
    docType: string;
    totalWidgets: number;
    implementedWidgets: number;
    nonImplementedWidgets: number;
  }>;
}

/**
 * Generate a mutually exclusive, exhaustive 3-tier coverage report across a corpus of Elementor documents.
 * Deduplicates shared templates by `documentId` so headers/footers/popups are never double-counted.
 */
export function generateCoverageReport(
  documents: ElementorDocument[],
  registry: WidgetRegistry,
): CoverageReport {
  const uniqueDocs = new Map<string, ElementorDocument>();
  for (const doc of documents) {
    if (!uniqueDocs.has(doc.documentId)) {
      uniqueDocs.set(doc.documentId, doc);
    }
  }

  const typeMap = new Map<
    string,
    {
      instances: number;
      implementedCount: number;
      schemaFallbackCount: number;
      unregisteredCount: number;
      skins: Set<string>;
      documents: Set<string>;
    }
  >();

  const nonImplementedLocations: UnimplementedWidgetLocation[] = [];
  const byDocument: CoverageReport["byDocument"] = [];

  let totalInstances = 0;
  let implementedInstances = 0;
  let schemaFallbackInstances = 0;
  let unregisteredInstances = 0;

  for (const doc of uniqueDocs.values()) {
    let docTotal = 0;
    let docImpl = 0;
    let docNonImpl = 0;

    const walk = (elements: ElementorElement[]) => {
      for (const el of elements) {
        if (el.elType === "widget") {
          totalInstances++;
          docTotal++;

          let entry = typeMap.get(el.widgetType);
          if (!entry) {
            entry = {
              instances: 0,
              implementedCount: 0,
              schemaFallbackCount: 0,
              unregisteredCount: 0,
              skins: new Set<string>(),
              documents: new Set<string>(),
            };
            typeMap.set(el.widgetType, entry);
          }

          entry.instances++;
          entry.skins.add(el.skin || "default");
          entry.documents.add(doc.documentId);

          const isRegistered =
            Object.hasOwn(registry, el.widgetType) && Boolean(registry[el.widgetType]);
          let tier: CoverageTier;
          if (!isRegistered) {
            tier = "unregistered";
          } else if (isKnownWidgetType(el.widgetType)) {
            const parsed = WidgetSchemas[el.widgetType].safeParse(el.settings);
            tier = parsed.success ? "implemented" : "schema-fallback";
          } else {
            // Custom registered widget via extendRegistry()
            tier = "implemented";
          }

          if (tier === "implemented") {
            entry.implementedCount++;
            implementedInstances++;
            docImpl++;
          } else if (tier === "schema-fallback") {
            entry.schemaFallbackCount++;
            schemaFallbackInstances++;
            docNonImpl++;
            nonImplementedLocations.push({
              documentId: doc.documentId,
              slug: doc.slug,
              elementId: el.id,
              widgetType: el.widgetType,
              skin: el.skin || "default",
              tier: "schema-fallback",
              hasRawHtml: Boolean(el.rawHtml && el.rawHtml.trim().length > 0),
            });
          } else {
            entry.unregisteredCount++;
            unregisteredInstances++;
            docNonImpl++;
            nonImplementedLocations.push({
              documentId: doc.documentId,
              slug: doc.slug,
              elementId: el.id,
              widgetType: el.widgetType,
              skin: el.skin || "default",
              tier: "unregistered",
              hasRawHtml: Boolean(el.rawHtml && el.rawHtml.trim().length > 0),
            });
          }
        }

        // Always recurse into nested elements (including Elementor 3.8+ Nested Elements inside widgets)
        if (Array.isArray(el.elements) && el.elements.length > 0) {
          walk(el.elements);
        }
      }
    };

    walk(doc.elements);
    byDocument.push({
      documentId: doc.documentId,
      slug: doc.slug,
      docType: doc.docType,
      totalWidgets: docTotal,
      implementedWidgets: docImpl,
      nonImplementedWidgets: docNonImpl,
    });
  }

  byDocument.sort((a, b) => a.documentId.localeCompare(b.documentId));

  const byWidgetType: WidgetTypeCoverageRow[] = [...typeMap.entries()]
    .map(([widgetType, info]) => {
      const tier: CoverageTier =
        info.unregisteredCount > 0
          ? "unregistered"
          : info.schemaFallbackCount > 0
            ? "schema-fallback"
            : "implemented";
      return {
        widgetType,
        tier,
        instances: info.instances,
        implementedCount: info.implementedCount,
        schemaFallbackCount: info.schemaFallbackCount,
        unregisteredCount: info.unregisteredCount,
        skins: [...info.skins].sort(),
        documents: [...info.documents].sort(),
      };
    })
    .sort((a, b) => b.instances - a.instances || a.widgetType.localeCompare(b.widgetType));

  const uniqueWidgetTypes = byWidgetType.length;
  const implementedTypes = byWidgetType.filter((r) => r.tier === "implemented").length;
  const schemaFallbackTypes = byWidgetType.filter((r) => r.tier === "schema-fallback").length;
  const unregisteredTypes = byWidgetType.filter((r) => r.tier === "unregistered").length;

  const computePct = (implemented: number, total: number): number => {
    if (total === 0) return 100;
    if (implemented === total) return 100;
    return Math.min(99.99, Math.floor((implemented * 10000) / total) / 100);
  };

  nonImplementedLocations.sort(
    (a, b) =>
      a.documentId.localeCompare(b.documentId) ||
      a.elementId.localeCompare(b.elementId) ||
      a.widgetType.localeCompare(b.widgetType),
  );

  return {
    documentsAnalyzed: uniqueDocs.size,
    uniqueWidgetTypes,
    implementedTypes,
    schemaFallbackTypes,
    unregisteredTypes,
    typeCoveragePercent: computePct(implementedTypes, uniqueWidgetTypes),
    totalInstances,
    implementedInstances,
    schemaFallbackInstances,
    unregisteredInstances,
    instanceCoveragePercent: computePct(implementedInstances, totalInstances),
    byWidgetType,
    nonImplementedLocations,
    byDocument,
  };
}

function escapeMdCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/`/g, "'").replace(/\r?\n/g, " ");
}

export function formatCoverageReportMarkdown(report: CoverageReport): string {
  const lines: string[] = [
    "# Elementor Widget Coverage Report",
    "",
    `- **Documents analyzed (deduplicated):** ${report.documentsAnalyzed}`,
    `- **Unique widget types:** ${report.implementedTypes}/${report.uniqueWidgetTypes} implemented (${report.typeCoveragePercent}%) — ${report.schemaFallbackTypes} schema-fallback, ${report.unregisteredTypes} unregistered`,
    `- **Total widget instances:** ${report.implementedInstances}/${report.totalInstances} implemented (${report.instanceCoveragePercent}%) — ${report.schemaFallbackInstances} schema-fallback, ${report.unregisteredInstances} unregistered`,
    "",
    "## By Widget Type",
    "",
    "| Widget Type | Tier | Instances (Impl / Fallback / Unreg) | Skins | Documents |",
    "|---|---|---:|---|---|",
  ];

  for (const row of report.byWidgetType) {
    lines.push(
      `| \`${escapeMdCell(row.widgetType)}\` | ${row.tier} | ${row.instances} (${row.implementedCount}/${row.schemaFallbackCount}/${row.unregisteredCount}) | ${escapeMdCell(row.skins.join(", "))} | ${row.documents.length} |`,
    );
  }

  if (report.byDocument.length > 0) {
    lines.push("", "## Per-Document Breakdown", "");
    lines.push("| Document ID | Slug | Type | Total | Implemented | Non-Implemented |");
    lines.push("|---|---|---|---:|---:|---:|");
    for (const d of report.byDocument) {
      lines.push(
        `| \`${escapeMdCell(d.documentId)}\` | \`${escapeMdCell(d.slug)}\` | ${escapeMdCell(d.docType)} | ${d.totalWidgets} | ${d.implementedWidgets} | ${d.nonImplementedWidgets} |`,
      );
    }
  }

  if (report.nonImplementedLocations.length > 0) {
    lines.push("", "## Non-Implemented Widget Locations", "");
    lines.push("| Document | Element ID | Widget Type | Tier | Has Raw HTML |");
    lines.push("|---|---|---|---|---|");
    for (const loc of report.nonImplementedLocations) {
      lines.push(
        `| \`${escapeMdCell(loc.documentId)}\` (${escapeMdCell(loc.slug)}) | \`${escapeMdCell(loc.elementId)}\` | \`${escapeMdCell(loc.widgetType)}\` | ${loc.tier} | ${loc.hasRawHtml ? "yes" : "no"} |`,
      );
    }
  }

  return lines.join("\n");
}
