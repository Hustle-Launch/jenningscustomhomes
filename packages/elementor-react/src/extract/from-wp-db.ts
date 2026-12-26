import type { z } from "zod";
import { sanitizeElementorCss, sanitizeElementorHtml } from "../registry/sanitize";
import type {
  ElementorDocTypeSchema,
  ElementorDocument,
  ElementorElement,
} from "../schemas/document";
import { ElementorDocumentSchema } from "../schemas/document";
import type { ElementorKit } from "../schemas/kit";
import { ElementorKitSchema } from "../schemas/kit";
import { ElementorBoolSchema } from "../schemas/primitives";
import { normalizeWidgetTypeAndSkin } from "../schemas/widgets";

export type SeoPluginAdapter = "rank-math" | "yoast" | "none";

export interface WpDbPostRecord {
  ID: number;
  post_name: string;
  post_title: string;
  post_type: string;
  post_status: string;
  post_modified_gmt?: string;
  meta: Record<string, string | unknown>;
}

export interface WpDbExportBundle {
  kitPost?: WpDbPostRecord;
  posts: WpDbPostRecord[];
  globalTemplates?: Record<number, WpDbPostRecord>;
  navMenus?: Record<string, Array<{ label: string; url: string }>>;
  seoPlugin?: SeoPluginAdapter;
  canonicalOrigin?: string;
}

/**
 * Lightweight, O(N) byte-accurate PHP `serialize()` parser supporting `N`, `b`, `i`, `d`, `s`, `a`, `O`,
 * plus graceful handling of `r`, `R`, `C` so raw phpMyAdmin exports of `_elementor_page_settings`
 * and `_elementor_conditions` parse cleanly without external PHP runtime dependencies.
 */
export function parsePhpSerialized(input: string): unknown {
  const trimmed = input.trim();
  if (!trimmed) return {};
  const bytes = new TextEncoder().encode(trimmed);
  const decoder = new TextDecoder("utf-8", { fatal: false });
  let offset = 0;

  const MAX_COLLECTION_ITEMS = 100_000;
  const MAX_DEPTH = 64;

  function findByte(target: number): number {
    for (let i = offset; i < bytes.length; i++) {
      if (bytes[i] === target) return i;
    }
    return -1;
  }

  function readUntilChar(ch: string): string {
    const code = ch.charCodeAt(0);
    const idx = findByte(code);
    if (idx < 0) throw new Error(`Malformed PHP serialized string at byte ${offset}`);
    const out = decoder.decode(bytes.subarray(offset, idx));
    offset = idx + 1;
    return out;
  }

  function readPhpString(): string {
    const rawLen = readUntilChar(":");
    if (!/^\d+$/.test(rawLen)) throw new Error(`Invalid PHP string length "${rawLen}"`);
    const byteLen = Number.parseInt(rawLen, 10);
    if (!Number.isFinite(byteLen) || byteLen < 0 || offset + 1 + byteLen + 1 > bytes.length) {
      throw new Error(`Out-of-bounds PHP string length ${byteLen}`);
    }
    if (bytes[offset] !== 0x22) throw new Error(`Expected '"' at byte ${offset}`);
    offset += 1;
    const str = decoder.decode(bytes.subarray(offset, offset + byteLen));
    offset += byteLen;
    if (bytes[offset] !== 0x22) throw new Error(`Expected closing '"' at byte ${offset}`);
    offset += 1;
    return str;
  }

  function parseValue(depth = 0): unknown {
    if (depth > MAX_DEPTH) throw new Error("PHP serialized nesting depth exceeded");
    if (offset >= bytes.length) throw new Error("Unexpected EOF in PHP serialized string");
    const type = String.fromCharCode(bytes[offset] ?? 0);

    if (type === "N") {
      if (bytes[offset + 1] !== 0x3b) throw new Error(`Expected ';' after N at ${offset}`);
      offset += 2;
      return null;
    }

    if (bytes[offset + 1] !== 0x3a) {
      throw new Error(`Expected ':' after type "${type}" at byte ${offset}`);
    }
    offset += 2;

    if (type === "b") {
      return readUntilChar(";") === "1";
    }
    if (type === "i") {
      return Number.parseInt(readUntilChar(";"), 10);
    }
    if (type === "d") {
      const raw = readUntilChar(";");
      if (raw === "INF") return Number.POSITIVE_INFINITY;
      if (raw === "-INF") return Number.NEGATIVE_INFINITY;
      if (raw === "NAN") return Number.NaN;
      return Number.parseFloat(raw);
    }
    if (type === "r" || type === "R") {
      // PHP object/value back-reference: consume index without failing whole payload
      readUntilChar(";");
      return null;
    }
    if (type === "s") {
      const str = readPhpString();
      if (bytes[offset] !== 0x3b) throw new Error(`Expected ';' after string at byte ${offset}`);
      offset += 1;
      return str;
    }
    if (type === "C") {
      // PHP custom Serializable class: C:<classLen>:"<class>":<dataLen>:{<raw>}
      readPhpString();
      if (bytes[offset] !== 0x3a) throw new Error(`Expected ':' after C class at ${offset}`);
      offset += 1;
      const rawDataLen = readUntilChar(":");
      if (!/^\d+$/.test(rawDataLen)) throw new Error(`Invalid C payload length "${rawDataLen}"`);
      const dataLen = Number.parseInt(rawDataLen, 10);
      if (bytes[offset] !== 0x7b || offset + 1 + dataLen >= bytes.length) {
        throw new Error(`Malformed C payload at ${offset}`);
      }
      offset += 1 + dataLen;
      if (bytes[offset] !== 0x7d) throw new Error(`Expected '}' after C payload at ${offset}`);
      offset += 1;
      return null;
    }
    if (type === "O") {
      readPhpString(); // byte-accurate UTF-8 class name
      if (bytes[offset] !== 0x3a) throw new Error(`Expected ':' after O class at ${offset}`);
      offset += 1;
      const rawCount = readUntilChar(":");
      if (!/^\d+$/.test(rawCount))
        throw new Error(`Invalid PHP object property count "${rawCount}"`);
      const propCount = Number.parseInt(rawCount, 10);
      if (!Number.isFinite(propCount) || propCount < 0 || propCount > MAX_COLLECTION_ITEMS) {
        throw new Error(`Invalid PHP object property count ${propCount}`);
      }
      if (bytes[offset] !== 0x7b) throw new Error(`Expected '{' at byte ${offset}`);
      offset += 1;
      const obj: Record<string, unknown> = {};
      for (let i = 0; i < propCount; i++) {
        const rawKey = String(parseValue(depth + 1) ?? "");
        // Strip PHP protected/private visibility prefixes (\0*\0 or \0Class\0)
        const cleanKey = rawKey.replace(/^\0[^\0]*\0/, "");
        const val = parseValue(depth + 1);
        if (cleanKey !== "__proto__" && cleanKey !== "constructor" && cleanKey !== "prototype") {
          obj[cleanKey] = val;
        }
      }
      if (bytes[offset] !== 0x7d) throw new Error(`Expected closing '}' at byte ${offset}`);
      offset += 1;
      return obj;
    }
    if (type === "a") {
      const rawLen = readUntilChar(":");
      if (!/^\d+$/.test(rawLen)) throw new Error(`Invalid PHP array length "${rawLen}"`);
      const len = Number.parseInt(rawLen, 10);
      if (!Number.isFinite(len) || len < 0 || len > MAX_COLLECTION_ITEMS) {
        throw new Error(`Invalid PHP array length ${len}`);
      }
      if (bytes[offset] !== 0x7b) throw new Error(`Expected '{' at byte ${offset}`);
      offset += 1;
      const entries: Array<[string | number, unknown]> = [];
      let isSequentialArray = true;
      for (let i = 0; i < len; i++) {
        const key = parseValue(depth + 1) as string | number;
        const val = parseValue(depth + 1);
        if (key !== i) isSequentialArray = false;
        entries.push([key, val]);
      }
      if (bytes[offset] !== 0x7d) throw new Error(`Expected closing '}' at byte ${offset}`);
      offset += 1;
      if (isSequentialArray) {
        return entries.map(([, v]) => v);
      }
      const obj: Record<string, unknown> = {};
      for (const [k, v] of entries) {
        const sk = String(k);
        if (sk !== "__proto__" && sk !== "constructor" && sk !== "prototype") {
          obj[sk] = v;
        }
      }
      return obj;
    }
    throw new Error(`Unsupported PHP serialized type "${type}" at byte ${offset}`);
  }

  try {
    return parseValue(0);
  } catch {
    return {};
  }
}

function parseMetaObject(raw: unknown): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === "object" && !Array.isArray(raw)) {
    return structuredClone(raw as Record<string, unknown>);
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return {};
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed);
        return typeof parsed === "object" && parsed && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : {};
      } catch {
        return {};
      }
    }
    if (/^[aOsibdNC]:/.test(trimmed)) {
      const parsed = parsePhpSerialized(trimmed);
      return typeof parsed === "object" && parsed && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    }
  }
  return {};
}

function inferDocType(post: WpDbPostRecord): z.infer<typeof ElementorDocTypeSchema> {
  const tplType = String(post.meta._elementor_template_type ?? "").toLowerCase();
  if (tplType === "header") return "header";
  if (tplType === "footer") return "footer";
  if (tplType === "single-page") return "single-page";
  if (tplType === "single-post") return "single-post";
  if (tplType === "popup") return "popup";
  if (tplType === "archive") return "archive";
  if (post.post_type === "e-landing-page") return "landing-page";
  if (post.post_type === "post") return "wp-post";
  return "wp-page";
}

function extractSeoFromMeta(
  post: WpDbPostRecord,
  adapter: SeoPluginAdapter,
  canonicalOrigin?: string,
  resolveMediaUrl?: (url: string) => string,
) {
  const slugPath =
    post.post_name === "home" ? "/" : `/${post.post_name.replace(/^\/+|\/+$/g, "")}/`;
  const defaultCanonical = canonicalOrigin
    ? `${canonicalOrigin.replace(/\/+$/, "")}${slugPath}`
    : undefined;

  const rewriteImg = (raw: unknown): string | undefined => {
    if (typeof raw !== "string" || !raw.trim()) return undefined;
    return resolveMediaUrl ? resolveMediaUrl(raw.trim()) : raw.trim();
  };

  if (adapter === "rank-math") {
    let robotsStr: string | undefined;
    const rawRobots = post.meta.rank_math_robots;
    if (Array.isArray(rawRobots)) {
      robotsStr = rawRobots.map(String).join(", ");
    } else if (typeof rawRobots === "string" && rawRobots.trim()) {
      const trimmed = rawRobots.trim();
      if (/^a:\d+:\{/.test(trimmed)) {
        const unserialized = parsePhpSerialized(trimmed);
        robotsStr = Array.isArray(unserialized)
          ? unserialized.map(String).join(", ")
          : typeof unserialized === "object" && unserialized
            ? Object.values(unserialized as Record<string, unknown>)
                .map(String)
                .join(", ")
            : undefined;
      } else {
        robotsStr = trimmed;
      }
    }

    return {
      title: String(post.meta.rank_math_title || post.post_title),
      description: String(post.meta.rank_math_description || ""),
      canonical: String(post.meta.rank_math_canonical_url || defaultCanonical || ""),
      robots: robotsStr,
      ogImage: rewriteImg(post.meta.rank_math_facebook_image),
      lastmod: post.post_modified_gmt,
      sourcePlugin: "rank-math" as const,
    };
  }

  if (adapter === "yoast") {
    return {
      title: String(post.meta._yoast_wpseo_title || post.post_title),
      description: String(post.meta._yoast_wpseo_metadesc || ""),
      canonical: String(post.meta._yoast_wpseo_canonical || defaultCanonical || ""),
      ogImage: rewriteImg(
        post.meta["_yoast_wpseo_opengraph-image"] ?? post.meta._yoast_wpseo_opengraph_image,
      ),
      lastmod: post.post_modified_gmt,
      sourcePlugin: "yoast" as const,
    };
  }

  return {
    title: post.post_title,
    description: "",
    canonical: defaultCanonical,
    lastmod: post.post_modified_gmt,
    sourcePlugin: "none" as const,
  };
}

function rewriteMediaSettingsUrls(
  settings: Record<string, unknown>,
  resolveMediaUrl?: (url: string) => string,
): void {
  if (!resolveMediaUrl) return;
  const singleKeys = [
    "image",
    "background_image",
    "background_image_tablet",
    "background_image_mobile",
    "background_overlay_image",
    "hosted_url",
    "poster",
    "author_avatar",
    "testimonial_image",
  ];
  for (const key of singleKeys) {
    const val = settings[key];
    if (
      val &&
      typeof val === "object" &&
      "url" in val &&
      typeof (val as { url?: unknown }).url === "string"
    ) {
      const u = (val as { url: string }).url.trim();
      if (u) (val as { url: string }).url = resolveMediaUrl(u);
    }
  }
  const arrayKeys = ["gallery", "background_slideshow_gallery"];
  for (const key of arrayKeys) {
    const arr = settings[key];
    if (Array.isArray(arr)) {
      for (const item of arr) {
        if (
          item &&
          typeof item === "object" &&
          "url" in item &&
          typeof (item as { url?: unknown }).url === "string"
        ) {
          const u = (item as { url: string }).url.trim();
          if (u) (item as { url: string }).url = resolveMediaUrl(u);
        }
      }
    }
  }
}

function rewriteHrefSettingsUrls(
  settings: Record<string, unknown>,
  resolveHref?: (url: string) => string,
): void {
  if (!resolveHref) return;
  const linkVal = settings.link;
  if (
    linkVal &&
    typeof linkVal === "object" &&
    "url" in linkVal &&
    typeof (linkVal as { url?: unknown }).url === "string"
  ) {
    const u = (linkVal as { url: string }).url.trim();
    if (u) (linkVal as { url: string }).url = resolveHref(u);
  }
  if (typeof settings.redirect_to === "string" && settings.redirect_to.trim()) {
    settings.redirect_to = resolveHref(settings.redirect_to.trim());
  }
  if (Array.isArray(settings.icon_list)) {
    for (const item of settings.icon_list) {
      if (item && typeof item === "object") {
        const rec = item as Record<string, unknown>;
        if (
          rec.link &&
          typeof rec.link === "object" &&
          typeof (rec.link as { url?: unknown }).url === "string"
        ) {
          const u = (rec.link as { url: string }).url.trim();
          if (u) (rec.link as { url: string }).url = resolveHref(u);
        }
      }
    }
  }
}

function normalizeRawElementTree(
  rawNodes: unknown[],
  options: {
    globalTemplates?: Record<number, WpDbPostRecord>;
    navMenus?: Record<string, Array<{ label: string; url: string }>>;
    resolveMediaUrl?: (url: string) => string;
    resolveHref?: (url: string) => string;
    visitedTemplateIds?: Set<number>;
  },
): ElementorElement[] {
  const results: ElementorElement[] = [];
  const visited = options.visitedTemplateIds ?? new Set<number>();

  for (const item of rawNodes) {
    if (!item || typeof item !== "object") continue;
    const raw = item as Record<string, unknown>;
    const elType = String(raw.elType ?? "");
    const id =
      String(raw.id ?? "").replace(/[^a-zA-Z0-9_-]/g, "") ||
      `el_${Math.random().toString(36).slice(2, 10)}`;
    const rawSettings = parseMetaObject(raw.settings);
    const childRaw = Array.isArray(raw.elements) ? raw.elements : [];

    // Resolve Elementor Global Widget (`widgetType: "global"`, numeric or numeric-string `templateID`)
    const rawTplId = raw.templateID;
    const templateId =
      typeof rawTplId === "number" && Number.isInteger(rawTplId)
        ? rawTplId
        : typeof rawTplId === "string" && /^\d+$/.test(rawTplId.trim())
          ? Number.parseInt(rawTplId.trim(), 10)
          : undefined;
    if (
      elType === "widget" &&
      raw.widgetType === "global" &&
      templateId !== undefined &&
      !visited.has(templateId)
    ) {
      const tpl = options.globalTemplates?.[templateId];
      const tplData = tpl?.meta._elementor_data;
      let parsedTpl: unknown[] | undefined;
      if (typeof tplData === "string") {
        try {
          const parsed = JSON.parse(tplData);
          if (Array.isArray(parsed)) parsedTpl = parsed;
        } catch {
          // fall through to normal widget handling
        }
      } else if (Array.isArray(tplData)) {
        parsedTpl = tplData;
      }
      if (parsedTpl) {
        const nextVisited = new Set(visited);
        nextVisited.add(templateId);
        const resolved = normalizeRawElementTree(parsedTpl, {
          ...options,
          visitedTemplateIds: nextVisited,
        });
        for (const node of resolved) {
          if (node.elType === "widget") {
            node.globalTemplateId = templateId;
          }
          results.push(node);
        }
        continue;
      }
    }

    // Rewrite media & href URLs across settings, custom_css, and pre-sanitize rich text settings
    rewriteMediaSettingsUrls(rawSettings, options.resolveMediaUrl);
    rewriteHrefSettingsUrls(rawSettings, options.resolveHref);
    if (typeof rawSettings.custom_css === "string") {
      rawSettings.custom_css = sanitizeElementorCss(rawSettings.custom_css, {
        elementId: id,
        resolveMediaUrl: options.resolveMediaUrl,
      });
    }
    if (typeof rawSettings.editor === "string") {
      rawSettings.editor = sanitizeElementorHtml(rawSettings.editor, {
        resolveHref: options.resolveHref,
        resolveImageSrc: options.resolveMediaUrl,
      });
    }

    if (elType === "widget") {
      const { widgetType, skin } = normalizeWidgetTypeAndSkin(
        String(raw.widgetType ?? "unknown"),
        typeof rawSettings._skin === "string" ? rawSettings._skin : undefined,
      );
      if (
        widgetType === "nav-menu" &&
        typeof rawSettings.menu === "string" &&
        options.navMenus?.[rawSettings.menu]
      ) {
        rawSettings.items = options.navMenus[rawSettings.menu]?.map((m) => ({
          ...m,
          url: options.resolveHref ? options.resolveHref(m.url) : m.url,
        }));
      }
      results.push({
        id,
        elType: "widget",
        widgetType,
        skin,
        settings: rawSettings,
        cssClasses: [],
        scopedCss: [],
        elements: normalizeRawElementTree(childRaw, options),
      });
    } else if (elType === "section") {
      results.push({
        id,
        elType: "section",
        isInner: ElementorBoolSchema.parse(raw.isInner),
        settings: rawSettings as never,
        cssClasses: [],
        scopedCss: [],
        elements: normalizeRawElementTree(childRaw, options),
      });
    } else if (elType === "column") {
      results.push({
        id,
        elType: "column",
        settings: rawSettings as never,
        cssClasses: [],
        scopedCss: [],
        elements: normalizeRawElementTree(childRaw, options),
      });
    } else if (elType === "container") {
      results.push({
        id,
        elType: "container",
        isInner: ElementorBoolSchema.parse(raw.isInner),
        settings: rawSettings as never,
        cssClasses: [],
        scopedCss: [],
        elements: normalizeRawElementTree(childRaw, options),
      });
    }
  }

  return results;
}

/**
 * Mode A Extractor: Normalize a WordPress DB / WP-CLI JSON bundle (`_elementor_data`,
 * `_elementor_page_settings`, Kit globals, Global Templates, Nav Menus, and SEO metadata)
 * into validated canonical `ElementorKit` + `ElementorDocument[]`.
 */
export function extractFromWpDbBundle(
  bundle: WpDbExportBundle,
  options?: { resolveMediaUrl?: (url: string) => string; resolveHref?: (url: string) => string },
): { kit: ElementorKit; documents: ElementorDocument[] } {
  const kitSettings = bundle.kitPost
    ? parseMetaObject(bundle.kitPost.meta._elementor_page_settings)
    : {};
  if (typeof kitSettings.custom_css === "string") {
    kitSettings.custom_css = sanitizeElementorCss(kitSettings.custom_css, {
      resolveMediaUrl: options?.resolveMediaUrl,
    });
  }
  const kit = ElementorKitSchema.parse({
    kitId: bundle.kitPost?.ID ?? 1,
    ...kitSettings,
  });

  const seoAdapter = bundle.seoPlugin ?? "rank-math";
  const documents: ElementorDocument[] = [];

  for (const post of bundle.posts) {
    const rawDataMeta = post.meta._elementor_data;
    let rawElements: unknown[] = [];
    if (typeof rawDataMeta === "string" && rawDataMeta.trim()) {
      rawElements = JSON.parse(rawDataMeta) as unknown[];
    } else if (Array.isArray(rawDataMeta)) {
      rawElements = rawDataMeta;
    }

    const docType = inferDocType(post);
    const pageSettings = parseMetaObject(post.meta._elementor_page_settings);
    if (typeof post.meta._wp_page_template === "string" && !pageSettings.template) {
      pageSettings.template = post.meta._wp_page_template;
    }

    const elements = normalizeRawElementTree(rawElements, {
      globalTemplates: bundle.globalTemplates,
      navMenus: bundle.navMenus,
      resolveMediaUrl: options?.resolveMediaUrl,
      resolveHref: options?.resolveHref,
    });

    const doc = ElementorDocumentSchema.parse({
      documentId: `${docType}:${post.ID}`,
      postId: post.ID,
      slug: post.post_name,
      title: post.post_title,
      docType,
      kitId: kit.kitId,
      sourceMode: "wp-db",
      pageSettings,
      seo: extractSeoFromMeta(post, seoAdapter, bundle.canonicalOrigin, options?.resolveMediaUrl),
      elements,
      scopedCss: [],
      customCss:
        typeof pageSettings.custom_css === "string"
          ? sanitizeElementorCss(pageSettings.custom_css, {
              resolveMediaUrl: options?.resolveMediaUrl,
            })
          : undefined,
    });

    documents.push(doc);
  }

  return { kit, documents };
}
