import * as csstree from "css-tree";
import { Parser } from "htmlparser2";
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
import type { ScopedCssRule } from "../schemas/primitives";
import { normalizeAndValidateUrl } from "../schemas/primitives";
import { normalizeWidgetTypeAndSkin } from "../schemas/widgets";

interface DomNode {
  type: "tag" | "text";
  name?: string;
  attribs?: Record<string, string>;
  data?: string;
  children: DomNode[];
  parent?: DomNode;
}

function parseDom(html: string): DomNode {
  const root: DomNode = { type: "tag", name: "root", attribs: {}, children: [] };
  const stack: DomNode[] = [root];
  const voidTags = new Set([
    "area",
    "base",
    "br",
    "col",
    "embed",
    "hr",
    "img",
    "input",
    "link",
    "meta",
    "param",
    "source",
    "track",
    "wbr",
  ]);

  const parser = new Parser(
    {
      onopentag(name, attribs) {
        const node: DomNode = {
          type: "tag",
          name: name.toLowerCase(),
          attribs,
          children: [],
          parent: stack[stack.length - 1],
        };
        stack[stack.length - 1]?.children.push(node);
        if (!voidTags.has(name.toLowerCase())) {
          stack.push(node);
        }
      },
      ontext(data) {
        stack[stack.length - 1]?.children.push({
          type: "text",
          data,
          children: [],
          parent: stack[stack.length - 1],
        });
      },
      onclosetag(name) {
        const lower = name.toLowerCase();
        if (voidTags.has(lower)) return;
        for (let i = stack.length - 1; i > 0; i--) {
          if (stack[i]?.name === lower) {
            stack.length = i;
            break;
          }
        }
      },
    },
    { decodeEntities: true, recognizeSelfClosing: true },
  );
  parser.write(html);
  parser.end();
  return root;
}

function serializeInnerHtml(node: DomNode): string {
  const voidTags = new Set(["br", "hr", "img", "input", "source"]);
  const render = (n: DomNode): string => {
    if (n.type === "text") return n.data ?? "";
    const tag = n.name ?? "div";
    const attrs = Object.entries(n.attribs ?? {})
      .map(([k, v]) => ` ${k}="${v.replace(/"/g, "&quot;")}"`)
      .join("");
    if (voidTags.has(tag)) return `<${tag}${attrs}>`;
    return `<${tag}${attrs}>${n.children.map(render).join("")}</${tag}>`;
  };
  return node.children.map(render).join("");
}

function getText(node: DomNode): string {
  if (node.type === "text") return node.data ?? "";
  if (node.name === "br") return " ";
  if (node.name === "script" || node.name === "style") return "";
  return node.children.map(getText).join("");
}

function hasClass(node: DomNode, cls: string): boolean {
  const c = node.attribs?.class ?? "";
  return c.split(/\s+/).includes(cls);
}

function findAll(root: DomNode, predicate: (n: DomNode) => boolean): DomNode[] {
  const out: DomNode[] = [];
  const walk = (n: DomNode) => {
    if (predicate(n)) out.push(n);
    for (const c of n.children) walk(c);
  };
  walk(root);
  return out;
}

function findFirst(root: DomNode, predicate: (n: DomNode) => boolean): DomNode | undefined {
  const stack: DomNode[] = [root];
  while (stack.length > 0) {
    const cur = stack.shift();
    if (!cur) continue;
    if (predicate(cur)) return cur;
    stack.unshift(...cur.children);
  }
  return undefined;
}

/**
 * Parse Elementor Kit CSS (`post-<kitId>.css`) via `css-tree` AST into a validated `ElementorKit`.
 */
export function parseKitFromCss(kitId: number, cssText: string): ElementorKit {
  const systemColors: Array<{ _id: string; title: string; color: string }> = [];
  const customColors: Array<{ _id: string; title: string; color: string }> = [];
  const typoMap = new Map<
    string,
    {
      _id: string;
      title: string;
      typography_font_family?: string;
      typography_font_weight?: string;
      typography_line_height?: { unit: string; size?: number };
    }
  >();
  const systemColorIds = new Set(["primary", "secondary", "text", "accent"]);
  let bodyFontSize = "18px";
  let bodyLineHeight: string | undefined;
  let bodyColor = "#444444";
  let bodyBgColor: string | undefined;
  let bodyFontFamily: string | undefined;
  let headingFontFamily: string | undefined;
  let headingColor: string | undefined;
  let linkColor: string | undefined;
  let linkFontFamily: string | undefined;
  let paragraphSpacing: string | undefined;
  let btnBg: string | undefined;
  let btnColor: string | undefined;
  let btnHoverBg: string | undefined;
  let btnRadius: string | undefined;
  let btnPadding: string | undefined;
  let containerWidth = 1140;
  let widgetSpacing: { unit: string; size: number } = { unit: "px", size: 20 };
  const headingSizes: Record<string, string> = {};
  const containerDefaultPadding: Record<string, string> = {};

  let foundDesktopContainerWidth = false;

  try {
    const ast = csstree.parse(cssText, { parseAtrulePrelude: false, parseRulePrelude: false });
    if (ast.type === "StyleSheet" && ast.children) {
      ast.children.forEach((topNode) => {
        if (topNode.type !== "Rule" || !topNode.prelude || !topNode.block) return;
        const selector = csstree.generate(topNode.prelude).trim();
        const isRootKitSel = selector === `.elementor-kit-${kitId}`;
        const headingMatch = selector.match(new RegExp(`^\\.elementor-kit-${kitId}\\s+(h[1-6])$`));
        const isParagraphSel = selector === `.elementor-kit-${kitId} p`;
        const isLinkSel = selector === `.elementor-kit-${kitId} a`;
        const isBtnNormalSel =
          selector.includes(`.elementor-kit-${kitId}`) &&
          selector.includes(".elementor-button") &&
          !selector.includes(":hover") &&
          !selector.includes(":focus");
        const isBtnHoverSel =
          selector.includes(":hover") &&
          (selector.includes("button") || selector.includes(".elementor-button"));

        csstree.walk(topNode.block as csstree.CssNode, {
          visit: "Declaration",
          enter(decl) {
            if (!decl.property || !decl.value) return;
            const prop = decl.property.trim();
            const val = csstree.generate(decl.value).trim();

            if (prop.startsWith("--e-global-color-")) {
              const id = prop.replace("--e-global-color-", "");
              const item = { _id: id, title: id, color: val };
              if (systemColorIds.has(id)) {
                if (!systemColors.some((c) => c._id === id)) systemColors.push(item);
              } else if (!customColors.some((c) => c._id === id)) {
                customColors.push(item);
              }
            } else if (prop.startsWith("--e-global-typography-")) {
              const m = prop.match(
                /^--e-global-typography-([a-zA-Z0-9_-]+)-(font-family|font-weight|line-height)$/,
              );
              if (m?.[1] && m[2]) {
                const entry = typoMap.get(m[1]) ?? { _id: m[1], title: m[1] };
                if (m[2] === "font-family")
                  entry.typography_font_family = /^"[^",]+"$|^'[^',]+'$/.test(val)
                    ? val.slice(1, -1)
                    : val;
                if (m[2] === "font-weight") entry.typography_font_weight = val;
                if (m[2] === "line-height") {
                  const lm = val.match(/^(-?\d+(?:\.\d+)?)(px|em|rem|%)?$/);
                  if (lm?.[1]) {
                    entry.typography_line_height = {
                      size: Number.parseFloat(lm[1]),
                      unit: lm[2] ?? "em",
                    };
                  }
                }
                typoMap.set(m[1], entry);
              }
            } else if (isRootKitSel && prop === "font-size") {
              bodyFontSize = val;
            } else if (isRootKitSel && prop === "line-height") {
              bodyLineHeight = val;
            } else if (isRootKitSel && prop === "color") {
              bodyColor = val;
            } else if (isRootKitSel && prop === "background-color") {
              bodyBgColor = val;
            } else if (isRootKitSel && prop === "font-family") {
              bodyFontFamily = /^"[^",]+"$|^'[^',]+'$/.test(val) ? val.slice(1, -1) : val;
            } else if (headingMatch?.[1]) {
              const hTag = headingMatch[1];
              if (prop === "font-size") headingSizes[hTag] = val;
              if (prop === "font-family" && !headingFontFamily) {
                headingFontFamily = val;
              }
              if (prop === "color" && !headingColor) {
                headingColor = val;
              }
            } else if (
              isParagraphSel &&
              (prop === "margin-block-end" || prop === "margin-bottom")
            ) {
              paragraphSpacing = val;
            } else if (isLinkSel && prop === "color") {
              linkColor = val;
            } else if (isLinkSel && prop === "font-family") {
              linkFontFamily = val;
            } else if (isBtnNormalSel && prop === "background-color") {
              btnBg = val;
            } else if (isBtnNormalSel && prop === "color") {
              btnColor = val;
            } else if (isBtnNormalSel && prop === "border-radius") {
              btnRadius = val;
            } else if (isBtnNormalSel && prop === "padding") {
              btnPadding = val;
            } else if (isBtnHoverSel && prop === "background-color") {
              btnHoverBg = val;
            } else if (
              !foundDesktopContainerWidth &&
              (selector.includes("elementor-section-boxed") || selector === ".e-con") &&
              (prop === "max-width" || prop === "--container-max-width")
            ) {
              const px = Number.parseInt(val, 10);
              if (Number.isFinite(px) && px > 0) {
                containerWidth = px;
                foundDesktopContainerWidth = true;
              }
            } else if (selector === ".e-con" && prop.startsWith("--container-default-padding-")) {
              const side = prop.replace("--container-default-padding-", "");
              if (side === "top" || side === "right" || side === "bottom" || side === "left") {
                containerDefaultPadding[side] = val;
              }
            } else if (
              prop === "margin-block-end" &&
              selector.includes("elementor-widget:not(:last-child)")
            ) {
              const sm = val.match(/^(\d+(?:\.\d+)?)(px|em|rem)$/);
              if (sm?.[1] && sm[2]) {
                widgetSpacing = { size: Number.parseFloat(sm[1]), unit: sm[2] };
              }
            }
          },
        });
      });
    }
  } catch {
    // Fallback to schema defaults if CSS fails parse
  }

  return ElementorKitSchema.parse({
    kitId,
    system_colors: systemColors,
    custom_colors: customColors,
    system_typography: [...typoMap.values()],
    container_width: { unit: "px", size: containerWidth },
    space_between_widgets: widgetSpacing,
    body_font_size: bodyFontSize,
    ...(bodyLineHeight ? { body_line_height: bodyLineHeight } : {}),
    body_color: bodyColor,
    ...(bodyBgColor ? { body_background_color: bodyBgColor } : {}),
    ...(bodyFontFamily ? { body_font_family: bodyFontFamily } : {}),
    ...(headingFontFamily ? { heading_font_family: headingFontFamily } : {}),
    ...(headingColor ? { heading_color: headingColor } : {}),
    ...(linkColor ? { link_color: linkColor } : {}),
    ...(linkFontFamily ? { link_font_family: linkFontFamily } : {}),
    ...(paragraphSpacing ? { paragraph_spacing: paragraphSpacing } : {}),
    ...(btnBg ? { button_background_color: btnBg } : {}),
    ...(btnColor ? { button_text_color: btnColor } : {}),
    ...(btnHoverBg ? { button_hover_background_color: btnHoverBg } : {}),
    ...(btnRadius ? { button_border_radius: btnRadius } : {}),
    ...(btnPadding ? { button_padding: btnPadding } : {}),
    ...(Object.keys(headingSizes).length > 0 ? { heading_sizes: headingSizes } : {}),
    ...(Object.keys(containerDefaultPadding).length > 0
      ? { container_default_padding: containerDefaultPadding }
      : {}),
  });
}

/**
 * Rewrite an Elementor CSS selector from `post-<id>.css` to target our React renderer's
 * `[data-el-id="<id>"]` and `[data-el-part="<part>"]` attributes cleanly.
 */
function rewriteElementorSelector(rawSelector: string): {
  selector: string;
  elementId?: string;
} | null {
  const idMatch = rawSelector.match(/\.elementor-element-(?!populated(?![-\w]))([a-zA-Z0-9_-]+)/);
  const elementId = idMatch?.[1];
  const hasGlobal = /\.elementor-global-\d+(?![-\w])/.test(rawSelector);
  // Keep rules that target a specific element ID, a Global Widget template, or a popup modal container
  if (!elementId && !hasGlobal && !rawSelector.includes("#elementor-popup-modal-")) {
    return null;
  }

  let sel = rawSelector
    .replace(/\.elementor-bc-flex-widget\s+/g, "")
    .replace(/\.elementor-\d+(?:\s*>\s*|\s+|(?=\.))/g, "")
    // Replace multi-word part classes FIRST before generic .elementor-* prefixes
    .replace(
      /\.elementor-widget-wrap\.elementor-element-populated(?![-\w])/g,
      '[data-el-part="column-wrap"]',
    )
    .replace(/\.elementor-element-populated(?![-\w])/g, '[data-el-part="column-wrap"]')
    .replace(/\.elementor-widget-wrap(?![-\w])/g, '[data-el-part="column-wrap"]')
    .replace(/\.elementor-widget-container(?![-\w])/g, '[data-el-part="widget-container"]')
    .replace(/\.elementor-background-overlay(?![-\w])/g, '[data-el-part="bg-overlay"]')
    .replace(/\.elementor-container(?![-\w])/g, '[data-el-part="container"]')
    .replace(/\.e-con-inner(?![-\w])/g, '[data-el-part="container"]')
    .replace(/\.elementor-spacer-inner(?![-\w])/g, '[data-el-part="spacer"]')
    // Replace Global Widget class with data-el-global attribute
    .replace(/\.elementor-global-(\d+)(?![-\w])/g, '[data-el-global="$1"]')
    // Now replace element ID selectors
    .replace(
      /\.elementor-element\.elementor-element-(?!populated(?![-\w]))([a-zA-Z0-9_-]+)/g,
      '[data-el-id="$1"]',
    )
    .replace(/\.elementor-element-(?!populated(?![-\w]))([a-zA-Z0-9_-]+)/g, '[data-el-id="$1"]')
    // Strip ALL redundant compound element-type classes & attributes attached directly to [data-el-id="..."] or [data-el-global="..."]
    .replace(
      /(\[data-el-(?:id|global)="[^"]+"\])(?:\.elementor-(?:column|section|widget|element)(?![-\w])|\[data-element_type="[^"]+"\])+/g,
      "$1",
    )
    .replace(
      /(?:\.elementor-(?:column|section|widget|element)(?![-\w])|\[data-element_type="[^"]+"\])+(?=\[data-el-(?:id|global)=")/g,
      "",
    )
    // Rewrite standalone descendant/child structural classes to data-el-type so combinators (`>`) stay valid
    .replace(
      /\.elementor-column\.elementor-element\[data-element_type="column"\]/g,
      '[data-el-type="column"]',
    )
    .replace(/\.elementor-column(?![-\w])/g, '[data-el-type="column"]')
    .replace(/\.elementor-section(?![-\w])/g, '[data-el-type="section"]')
    .replace(/\.elementor-widget(?![-\w])/g, '[data-el-type="widget"]')
    .replace(/\.e-con(?![-\w])/g, '[data-el-type="container"]')
    .replace(/:not\(\.elementor-motion-effects-element-type-background\)/g, "")
    .replace(
      /\s*>\s*\.elementor-motion-effects-container\s*>\s*\.elementor-motion-effects-layer/g,
      "",
    )
    .replace(/\s+/g, " ")
    .trim();

  // Split top-level comma-separated selectors safely (respecting quotes, parentheses, and brackets)
  const rawParts: string[] = [];
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let cur = "";
  for (let i = 0; i < sel.length; i++) {
    const ch = sel[i];
    if (ch === "\\" && (inSingle || inDouble) && i + 1 < sel.length) {
      cur += ch + (sel[i + 1] ?? "");
      i++;
      continue;
    }
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      cur += ch;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      cur += ch;
      continue;
    }
    if (!inSingle && !inDouble) {
      if (ch === "(" || ch === "[") depth++;
      else if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
      if (ch === "," && depth === 0) {
        rawParts.push(cur.trim());
        cur = "";
        continue;
      }
    }
    cur += ch;
  }
  if (cur.trim()) rawParts.push(cur.trim());

  // Validate each rewritten selector via css-tree AST and reject dangling combinators
  const validParts: string[] = [];
  const seenParts = new Set<string>();
  for (const part of rawParts) {
    if (!part || /^[>+~]|[>+~]$|[>+~]\s*[>+~]/.test(part) || seenParts.has(part)) continue;
    let failed = false;
    try {
      csstree.parse(`${part} { color: inherit; }`, {
        onParseError() {
          failed = true;
        },
      });
    } catch {
      failed = true;
    }
    if (!failed) {
      seenParts.add(part);
      validParts.push(part);
    }
  }
  if (validParts.length === 0) return null;
  sel = validParts.join(", ");

  return { selector: sel, elementId };
}

/**
 * Parse Elementor's generated `post-<id>.css` via `css-tree` AST into per-element `ScopedCssRule[]`,
 * rewriting all `url(...)` media references through the injected `resolveMediaUrl` callback.
 */
export function parsePostCssToScopedRules(
  cssText: string,
  options?: { resolveMediaUrl?: (url: string) => string },
): { byElementId: Map<string, ScopedCssRule[]>; documentRules: ScopedCssRule[] } {
  const byElementId = new Map<string, ScopedCssRule[]>();
  const documentRules: ScopedCssRule[] = [];

  if (!cssText.trim()) return { byElementId, documentRules };

  const ast = csstree.parse(cssText, { parseRulePrelude: false, parseAtrulePrelude: false });

  const processRule = (ruleNode: csstree.Rule, media?: string) => {
    if (!ruleNode.prelude || !ruleNode.block) return;
    const rawSel = csstree.generate(ruleNode.prelude).trim();
    const rawDecls = csstree
      .generate(ruleNode.block)
      .replace(/^\{|\}$/g, "")
      .trim();
    if (!rawDecls) return;

    // Skip Elementor icon-font/font-family noise that would re-introduce external fonts
    const cleanDecls = sanitizeElementorCss(rawDecls, {
      resolveMediaUrl: options?.resolveMediaUrl,
    });
    if (!cleanDecls) return;

    const rewritten = rewriteElementorSelector(rawSel);
    if (!rewritten) return;

    const rule: ScopedCssRule = {
      selector: rewritten.selector,
      declarations: cleanDecls,
      ...(media ? { media } : {}),
    };

    if (rewritten.elementId) {
      const list = byElementId.get(rewritten.elementId) ?? [];
      list.push(rule);
      byElementId.set(rewritten.elementId, list);
    } else {
      documentRules.push(rule);
    }
  };

  if (ast.type === "StyleSheet" && ast.children) {
    ast.children.forEach((child) => {
      if (child.type === "Rule") {
        processRule(child);
      } else if (child.type === "Atrule" && child.name?.toLowerCase() === "media" && child.block) {
        const media = child.prelude ? csstree.generate(child.prelude).trim() : undefined;
        child.block.children.forEach((inner) => {
          if (inner.type === "Rule") {
            processRule(inner, media);
          }
        });
      }
    });
  }

  return { byElementId, documentRules };
}

function safeParseJsonAttr(raw: string | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return typeof parsed === "object" && parsed && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function pickBestImgSrc(imgNode: DomNode): string {
  const a = imgNode.attribs ?? {};
  // Prefer data-lazy-src or src (avoid data:image/svg+xml placeholders!)
  const candidates = [a["data-lazy-src"], a["data-src"], a.src].filter((s): s is string =>
    Boolean(s && !s.startsWith("data:")),
  );
  return candidates[0] ?? "";
}

function extractWidgetSettingsFromDom(
  node: DomNode,
  widgetType: string,
  dataSettings: Record<string, unknown>,
  options?: { resolveMediaUrl?: (url: string) => string; resolveHref?: (url: string) => string },
): Record<string, unknown> {
  const settings: Record<string, unknown> = { ...dataSettings };
  const resolveImg = (u: string) =>
    u && options?.resolveMediaUrl ? options.resolveMediaUrl(u) : u;
  const resolveLink = (u: string) => (u && options?.resolveHref ? options.resolveHref(u) : u);

  if (widgetType === "heading") {
    const heading = findFirst(
      node,
      (n) => n.type === "tag" && hasClass(n, "elementor-heading-title"),
    );
    if (heading) {
      settings.header_size = heading.name ?? "h2";
      const anchor = findFirst(heading, (n) => n.name === "a");
      if (anchor?.attribs?.href) {
        settings.link = {
          url: resolveLink(anchor.attribs.href),
          is_external: anchor.attribs.target === "_blank",
        };
        settings.title = sanitizeElementorHtml(serializeInnerHtml(anchor), {
          resolveHref: resolveLink,
        }).trim();
      } else {
        settings.title = sanitizeElementorHtml(serializeInnerHtml(heading), {
          resolveHref: resolveLink,
        }).trim();
      }
    }
  } else if (widgetType === "text-editor") {
    const container = findFirst(node, (n) => hasClass(n, "elementor-widget-container")) ?? node;
    settings.editor = sanitizeElementorHtml(serializeInnerHtml(container), {
      resolveHref: resolveLink,
      resolveImageSrc: resolveImg,
    }).trim();
  } else if (
    widgetType === "image" ||
    widgetType === "theme-site-logo" ||
    widgetType === "theme-post-featured-image"
  ) {
    const img = findFirst(node, (n) => n.name === "img");
    const anchor = findFirst(node, (n) => n.name === "a");
    if (img) {
      settings.image = {
        url: resolveImg(pickBestImgSrc(img)),
        alt: img.attribs?.alt ?? "",
        width: img.attribs?.width ? Number.parseInt(img.attribs.width, 10) : undefined,
        height: img.attribs?.height ? Number.parseInt(img.attribs.height, 10) : undefined,
      };
    }
    if (anchor?.attribs?.href) {
      settings.link = {
        url: resolveLink(anchor.attribs.href),
        is_external: anchor.attribs.target === "_blank",
      };
    }
    if (anchor?.attribs?.id) {
      settings.button_css_id = anchor.attribs.id;
    }
    const caption = findFirst(node, (n) => n.name === "figcaption");
    if (caption) {
      settings.caption = getText(caption).trim();
    }
  } else if (widgetType === "button") {
    const anchor = findFirst(node, (n) => n.name === "a" && hasClass(n, "elementor-button"));
    const textEl = findFirst(node, (n) => hasClass(n, "elementor-button-text"));
    settings.text = textEl ? getText(textEl).trim() : anchor ? getText(anchor).trim() : "";
    if (anchor?.attribs?.href) {
      settings.link = {
        url: resolveLink(anchor.attribs.href),
        is_external: anchor.attribs.target === "_blank",
      };
    }
    if (anchor?.attribs?.id) {
      settings.button_css_id = anchor.attribs.id;
    }
    const iconSvg = findFirst(node, (n) => hasClass(n, "elementor-button-icon"));
    if (iconSvg) {
      const iClass = findFirst(iconSvg, (n) => n.name === "i")?.attribs?.class;
      const svgClass = findFirst(iconSvg, (n) => n.name === "svg")?.attribs?.class;
      settings.selected_icon = {
        value:
          iClass ||
          svgClass ||
          (settings.text?.toString().match(/\d{3}-\d{3}/) ? "phone" : "arrow"),
      };
    }
    const sizeMatch = (anchor?.attribs?.class ?? "").match(/elementor-size-(xs|sm|md|lg|xl)/);
    if (sizeMatch?.[1]) settings.size = sizeMatch[1];
    const animMatch = (anchor?.attribs?.class ?? "").match(/elementor-animation-([a-z-]+)/);
    if (animMatch?.[1]) settings.hover_animation = animMatch[1];
  } else if (widgetType === "video") {
    const video = findFirst(node, (n) => n.name === "video");
    const src =
      video?.attribs?.src || findFirst(node, (n) => n.name === "source")?.attribs?.src || "";
    if (src) {
      settings.video_type = "hosted";
      settings.hosted_url = { url: resolveImg(src) };
    }
    if (video?.attribs?.poster) {
      settings.poster = { url: resolveImg(video.attribs.poster) };
    }
    settings.controls = Boolean(video?.attribs && "controls" in video.attribs);
    settings.autoplay =
      Boolean(video?.attribs && "autoplay" in video.attribs) || Boolean(dataSettings.autoplay);
    settings.mute =
      Boolean(video?.attribs && "muted" in video.attribs) || Boolean(dataSettings.mute);
    settings.loop =
      Boolean(video?.attribs && "loop" in video.attribs) || Boolean(dataSettings.loop);
  } else if (widgetType === "animated-headline") {
    const headline = findFirst(node, (n) => hasClass(n, "elementor-headline"));
    settings.tag = headline?.name ?? "h2";
    const before = findFirst(node, (n) => hasClass(n, "elementor-headline-plain-text"));
    const dynamic = findFirst(node, (n) => hasClass(n, "elementor-headline-dynamic-text"));
    settings.before_text = before ? getText(before).trim() : "";
    const isRotate =
      dataSettings.headline_style === "rotate" &&
      typeof dataSettings.rotating_text === "string" &&
      dataSettings.rotating_text.trim().length > 0;
    if (!isRotate) {
      settings.highlighted_text =
        (typeof dataSettings.highlighted_text === "string" && dataSettings.highlighted_text) ||
        (dynamic ? getText(dynamic).trim() : "");
    }
  } else if (widgetType === "icon") {
    const iconWrapper = findFirst(node, (n) => hasClass(n, "elementor-icon")) ?? node;
    const svgCls = findFirst(iconWrapper, (n) => n.name === "svg")?.attribs?.class ?? "";
    const iCls = findFirst(iconWrapper, (n) => n.name === "i")?.attribs?.class ?? "";
    const iconName = (svgCls || iCls).trim();
    if (iconName) {
      settings.icon_name = iconName;
      settings.selected_icon = { value: iconName };
    }
    if (hasClass(node, "elementor-view-stacked")) settings.view = "stacked";
    else if (hasClass(node, "elementor-view-framed")) settings.view = "framed";
    if (hasClass(node, "elementor-shape-square")) settings.shape = "square";
    const anchor = findFirst(node, (n) => n.name === "a");
    if (anchor?.attribs?.href) {
      settings.link = {
        url: resolveLink(anchor.attribs.href),
        is_external: anchor.attribs.target === "_blank",
      };
    }
    if (anchor?.attribs?.id) {
      settings.button_css_id = anchor.attribs.id;
    }
  } else if (widgetType === "star-rating") {
    const title = findFirst(node, (n) => hasClass(n, "elementor-star-rating__title"));
    if (title) settings.title = getText(title).trim();
    const ratingEl = findFirst(node, (n) => hasClass(n, "elementor-star-rating"));
    const match = (ratingEl?.attribs?.title ?? "").match(/(\d+(?:\.\d+)?)\/(\d+)/);
    if (match?.[1] && match[2]) {
      settings.rating = Number.parseFloat(match[1]);
      settings.rating_scale = Number.parseInt(match[2], 10);
    }
  } else if (widgetType === "social-icons") {
    const anchors = findAll(node, (n) => n.name === "a" && hasClass(n, "elementor-social-icon"));
    settings.social_icon_list = anchors.map((a, idx) => {
      const cls = a.attribs?.class ?? "";
      const brandMatch = cls.match(/elementor-social-icon-([a-z0-9-]+)/);
      const sr = findFirst(a, (n) => hasClass(n, "elementor-screen-only"));
      const name = sr ? getText(sr).trim() : (brandMatch?.[1] ?? "social");
      return {
        _id: `social_${idx}`,
        name,
        social_icon: { value: brandMatch?.[1] ?? name },
        link: { url: resolveLink(a.attribs?.href ?? "#"), is_external: true },
      };
    });
  } else if (widgetType === "nav-menu") {
    const mainNav = findFirst(node, (n) => hasClass(n, "elementor-nav-menu--main")) ?? node;
    const links = findAll(mainNav, (n) => n.name === "a" && hasClass(n, "elementor-item"));
    const seen = new Set<string>();
    const items: Array<{ label: string; url: string }> = [];
    for (const a of links) {
      const label = getText(a).trim();
      const url = resolveLink(a.attribs?.href ?? "/");
      const key = `${label}|${url}`;
      if (label && !seen.has(key)) {
        seen.add(key);
        items.push({ label, url });
      }
    }
    settings.items = items;
    if (typeof dataSettings.layout === "string") settings.layout = dataSettings.layout;
  } else if (widgetType === "icon-list") {
    const lis = findAll(node, (n) => n.name === "li" && hasClass(n, "elementor-icon-list-item"));
    settings.icon_list = lis.map((li, idx) => {
      const textEl = findFirst(li, (n) => hasClass(n, "elementor-icon-list-text"));
      const a = findFirst(li, (n) => n.name === "a");
      const svgCls = findFirst(li, (n) => n.name === "svg")?.attribs?.class ?? "";
      const iCls = findFirst(li, (n) => n.name === "i")?.attribs?.class ?? "";
      const text = textEl ? getText(textEl).trim() : getText(li).trim();
      const iconGuess =
        svgCls ||
        iCls ||
        (a?.attribs?.href?.startsWith("tel:")
          ? "phone"
          : a?.attribs?.href?.startsWith("mailto:")
            ? "paper-plane"
            : "map-marker");
      return {
        _id: `il_${idx}`,
        text,
        icon_name: iconGuess,
        link: a?.attribs?.href
          ? { url: resolveLink(a.attribs.href), is_external: a.attribs.target === "_blank" }
          : undefined,
      };
    });
  } else if (widgetType === "icon-box") {
    const titleEl = findFirst(node, (n) => hasClass(n, "elementor-icon-box-title"));
    const descEl = findFirst(node, (n) => hasClass(n, "elementor-icon-box-description"));
    const svgCls = findFirst(node, (n) => n.name === "svg")?.attribs?.class ?? "";
    const iCls = findFirst(node, (n) => n.name === "i")?.attribs?.class ?? "";
    if (titleEl) {
      settings.title_text = getText(titleEl).trim();
      settings.title_size = titleEl.name ?? "h3";
    }
    if (descEl) {
      settings.description_text = sanitizeElementorHtml(serializeInnerHtml(descEl), {
        resolveHref: resolveLink,
      }).trim();
    }
    settings.icon_name = svgCls || iCls || "hammer";
  } else if (widgetType === "sitemap") {
    const sections = findAll(node, (n) => hasClass(n, "elementor-sitemap-section"));
    settings.sitemap_items = sections.map((sec) => {
      const titleEl = findFirst(sec, (n) => hasClass(n, "elementor-sitemap-title"));
      const links = findAll(sec, (n) => n.name === "a").map((a) => ({
        label: getText(a).trim(),
        url: resolveLink(a.attribs?.href ?? "/"),
      }));
      return {
        title: titleEl ? getText(titleEl).trim() : undefined,
        links,
      };
    });
  } else if (widgetType === "gallery") {
    const titleNodes = findAll(node, (n) => hasClass(n, "elementor-gallery-title"));
    const galleryCategories: Array<{ id: string; title: string }> = [];
    for (const tNode of titleNodes) {
      const idxAttr = tNode.attribs?.["data-gallery-index"];
      const titleText = getText(tNode).trim();
      if (idxAttr !== undefined && idxAttr !== "all" && titleText) {
        galleryCategories.push({ id: idxAttr, title: titleText });
      }
    }
    if (galleryCategories.length > 0) {
      settings.gallery_type = "multiple";
      settings.gallery_categories = galleryCategories;
      settings.show_all_galleries = titleNodes.some(
        (n) => n.attribs?.["data-gallery-index"] === "all",
      );
    }

    const itemNodes = findAll(node, (n) => hasClass(n, "e-gallery-item"));
    const candidates = itemNodes.length > 0 ? itemNodes : findAll(node, (n) => n.name === "img");
    const urls = new Set<string>();
    const gallery: Array<{ url: string; alt: string; tags?: string[] }> = [];
    for (const el of candidates) {
      const innerImg =
        el.name === "img"
          ? el
          : findFirst(el, (n) => hasClass(n, "e-gallery-image") || n.name === "img");
      const rawUrl =
        el.attribs?.href ||
        innerImg?.attribs?.["data-thumbnail"] ||
        el.attribs?.["data-thumbnail"] ||
        (innerImg?.name === "img" ? pickBestImgSrc(innerImg) : "");
      if (!rawUrl || rawUrl.startsWith("data:")) continue;
      const resolved = resolveImg(rawUrl);
      const rawTags = el.attribs?.["data-e-gallery-tags"]
        ?.split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      const alt =
        el.attribs?.["data-elementor-lightbox-title"] ||
        innerImg?.attribs?.["aria-label"] ||
        el.attribs?.alt ||
        "";
      if (resolved && !urls.has(resolved)) {
        urls.add(resolved);
        gallery.push({
          url: resolved,
          alt,
          ...(rawTags && rawTags.length > 0 ? { tags: rawTags } : {}),
        });
      }
    }
    settings.gallery = gallery;
  } else if (widgetType === "google_maps") {
    const iframe = findFirst(node, (n) => n.name === "iframe");
    if (iframe?.attribs?.src) {
      settings.embed_url = iframe.attribs.src;
    }
    const label = iframe?.attribs?.title || iframe?.attribs?.["aria-label"] || "";
    if (label) settings.address = label;
  } else if (widgetType === "blockquote") {
    const contentEl = findFirst(node, (n) => hasClass(n, "elementor-blockquote__content"));
    const authorEl = findFirst(node, (n) => hasClass(n, "elementor-blockquote__author"));
    if (contentEl) {
      settings.blockquote_content = sanitizeElementorHtml(serializeInnerHtml(contentEl), {
        resolveHref: resolveLink,
      }).trim();
    }
    if (authorEl) {
      settings.author_name = getText(authorEl).trim();
    }
    const nodeClasses = node.attribs?.class ?? "";
    const skinMatch = nodeClasses.match(
      /elementor-blockquote--skin-(border|quotation|boxed|clean)/,
    );
    if (skinMatch?.[1]) settings.blockquote_skin = skinMatch[1];
    const alignMatch = nodeClasses.match(/elementor-blockquote--align-(left|center|right)/);
    if (alignMatch?.[1]) settings.alignment = alignMatch[1];
  } else if (widgetType === "template") {
    const nestedDoc = findFirst(
      node,
      (n) =>
        Boolean(n.attribs?.["data-elementor-id"]) && Boolean(n.attribs?.["data-elementor-type"]),
    );
    if (nestedDoc?.attribs?.["data-elementor-id"]) {
      const tid = Number.parseInt(nestedDoc.attribs["data-elementor-id"], 10);
      if (Number.isFinite(tid) && tid > 0) settings.template_id = tid;
    }
    if (nestedDoc?.attribs?.["data-elementor-type"]) {
      settings.template_type = nestedDoc.attribs["data-elementor-type"];
    }
  } else if (widgetType === "form") {
    const formEl = findFirst(node, (n) => n.name === "form");
    settings.form_name = formEl?.attribs?.name ?? "Form";
    settings.form_id = formEl?.attribs?.id ?? undefined;
    const groups = findAll(
      node,
      (n) => hasClass(n, "elementor-field-group") && !hasClass(n, "elementor-field-type-submit"),
    );
    settings.form_fields = groups.map((g, idx) => {
      const label = findFirst(g, (n) => n.name === "label");
      const textarea = findFirst(g, (n) => n.name === "textarea");
      const select = findFirst(g, (n) => n.name === "select");
      const input = findFirst(g, (n) => n.name === "input");
      const control = textarea ?? select ?? input;
      const rawType = textarea ? "textarea" : select ? "select" : (input?.attribs?.type ?? "text");
      const fieldType =
        rawType === "email" ||
        rawType === "tel" ||
        rawType === "textarea" ||
        rawType === "select" ||
        rawType === "checkbox" ||
        rawType === "radio" ||
        rawType === "number" ||
        rawType === "url"
          ? rawType
          : "text";
      const nameAttr = control?.attribs?.name ?? "";
      const idMatch = nameAttr.match(/form_fields\[([^\]]+)\]/);
      const optionLabel =
        fieldType === "checkbox"
          ? findFirst(g, (n) => n.name === "label" && n.attribs?.for === control?.attribs?.id)
          : undefined;
      const cleanLabel = (optionLabel ? getText(optionLabel) : label ? getText(label) : "")
        .replace(/\s+/g, " ")
        .trim();
      const rawPlaceholder = (control?.attribs?.placeholder ?? "").replace(/\s+/g, " ").trim();
      return {
        _id: `field_${idx}`,
        custom_id: idMatch?.[1] ?? control?.attribs?.id ?? `field_${idx}`,
        field_type: fieldType,
        field_label: cleanLabel,
        placeholder: rawPlaceholder,
        required: Boolean(control?.attribs && "required" in control.attribs),
      };
    });
    const submitBtn = findFirst(node, (n) => n.name === "button" && n.attribs?.type === "submit");
    if (submitBtn) {
      settings.button_text = getText(submitBtn).trim() || "Send";
      const submitSvg = findFirst(submitBtn, (n) => n.name === "svg")?.attribs?.class;
      const submitI = findFirst(submitBtn, (n) => n.name === "i")?.attribs?.class;
      if (submitSvg || submitI) {
        settings.selected_button_icon = { value: submitSvg || submitI };
      }
    }
  } else if (widgetType === "html") {
    const container = findFirst(node, (n) => hasClass(n, "elementor-widget-container")) ?? node;
    settings.html = sanitizeElementorHtml(serializeInnerHtml(container), {
      resolveHref: resolveLink,
      resolveImageSrc: resolveImg,
    }).trim();
  } else if (widgetType === "theme-post-title") {
    const h = findFirst(node, (n) => hasClass(n, "elementor-heading-title"));
    if (h) {
      settings.header_size = h.name ?? "h1";
      settings.title = getText(h).trim();
    }
  } else if (widgetType === "theme-post-excerpt") {
    const c = findFirst(node, (n) => hasClass(n, "elementor-widget-container"));
    if (c) settings.excerpt = getText(c).trim();
  } else if (widgetType === "post-info") {
    const items = findAll(node, (n) => hasClass(n, "elementor-icon-list-item"));
    settings.icon_list = items.map((li) => {
      const a = findFirst(li, (n) => n.name === "a");
      return {
        text: getText(li).trim(),
        url: a?.attribs?.href ? resolveLink(a.attribs.href) : undefined,
      };
    });
  } else if (widgetType === "author-box") {
    const nameEl = findFirst(node, (n) => hasClass(n, "elementor-author-box__name"));
    const bioEl = findFirst(node, (n) => hasClass(n, "elementor-author-box__bio"));
    const img = findFirst(node, (n) => n.name === "img");
    if (nameEl) settings.author_name = getText(nameEl).trim();
    if (bioEl)
      settings.author_bio = sanitizeElementorHtml(serializeInnerHtml(bioEl), {
        resolveHref: resolveLink,
        resolveImageSrc: resolveImg,
      }).trim();
    if (img)
      settings.author_avatar = {
        url: resolveImg(pickBestImgSrc(img)),
        alt: img.attribs?.alt ?? "",
      };
  }

  return settings;
}

function extractElementsFromRoot(
  rootNode: DomNode,
  cssByElementId: Map<string, ScopedCssRule[]>,
  options?: { resolveMediaUrl?: (url: string) => string; resolveHref?: (url: string) => string },
): ElementorElement[] {
  const out: ElementorElement[] = [];

  const walkForDirectElementorChildren = (container: DomNode) => {
    for (const child of container.children) {
      if (child.type !== "tag") continue;
      // Stop if we hit a nested separate Elementor document root (`data-elementor-id`)
      if (child.attribs?.["data-elementor-id"] && child !== rootNode) {
        continue;
      }

      const elType = child.attribs?.["data-element_type"];
      const rawId = child.attribs?.["data-id"];

      if (elType && rawId) {
        const id = rawId.replace(/[^a-zA-Z0-9_-]/g, "");
        const cssClasses = (child.attribs?.class ?? "").split(/\s+/).filter(Boolean);
        const dataSettings = safeParseJsonAttr(child.attribs?.["data-settings"]);
        const scopedCss = cssByElementId.get(id) ?? [];

        if (elType === "section") {
          const settings: Record<string, unknown> = { ...dataSettings };
          if (cssClasses.includes("elementor-section-full_width")) settings.layout = "full_width";
          if (cssClasses.includes("elementor-section-height-full")) settings.height = "full";
          if (cssClasses.includes("elementor-reverse-mobile")) settings.reverse_order_mobile = true;
          if (cssClasses.includes("elementor-reverse-tablet")) settings.reverse_order_tablet = true;
          if (cssClasses.includes("elementor-hidden-desktop")) settings.hide_desktop = true;
          if (cssClasses.includes("elementor-hidden-tablet")) settings.hide_tablet = true;
          if (cssClasses.includes("elementor-hidden-mobile")) settings.hide_mobile = true;
          if (child.attribs?.id) settings._element_id = child.attribs.id;

          // Detect column gap preset class on inner container
          const innerContainer = findFirst(child, (n) => hasClass(n, "elementor-container"));
          const gapMatch = (innerContainer?.attribs?.class ?? "").match(
            /elementor-column-gap-(no|narrow|default|extended|wide|wider)/,
          );
          if (gapMatch?.[1]) settings.gap = gapMatch[1];

          // Rewrite background_slideshow_gallery URLs through resolveMediaUrl
          if (Array.isArray(settings.background_slideshow_gallery) && options?.resolveMediaUrl) {
            settings.background_slideshow_gallery = (
              settings.background_slideshow_gallery as Array<Record<string, unknown>>
            ).map((item) => ({
              ...item,
              url:
                typeof item.url === "string"
                  ? (options.resolveMediaUrl?.(item.url) ?? item.url)
                  : item.url,
            }));
          }

          // Extract background-image url from scopedCss if present so hero promotion can use it
          for (const rule of scopedCss) {
            const bgMatch = rule.declarations.match(
              /background-image\s*:\s*url\(\s*["']?([^)"']+)["']?\s*\)/i,
            );
            if (bgMatch?.[1] && !rule.selector.includes("bg-overlay")) {
              settings.background_image = { url: bgMatch[1] };
              break;
            }
          }

          // Extract shape dividers directly attached to this section
          const directShapes = child.children.filter((c) => hasClass(c, "elementor-shape"));
          for (const sh of directShapes) {
            const pos = hasClass(sh, "elementor-shape-top") ? "shape_top" : "shape_bottom";
            const shapeType = sh.attribs?.["data-shape"] ?? "tilt";
            const negative = sh.attribs?.["data-negative"] === "true";
            const flip =
              hasClass(sh, "elementor-shape-flip") ||
              Boolean(dataSettings[`shape_divider_${pos === "shape_top" ? "top" : "bottom"}_flip`]);
            // Find fill color from scopedCss if present
            let color: string | undefined;
            for (const r of scopedCss) {
              if (
                r.selector.includes(
                  pos === "shape_top" ? "elementor-shape-top" : "elementor-shape-bottom",
                ) &&
                r.declarations.includes("fill:")
              ) {
                const fm = r.declarations.match(/fill\s*:\s*([^;]+)/i);
                if (fm?.[1]) color = fm[1].trim();
              }
            }
            settings[pos] = { type: shapeType, negative, flip, color };
          }

          out.push({
            id,
            elType: "section",
            isInner: cssClasses.includes("elementor-inner-section"),
            settings: settings as never,
            cssClasses,
            scopedCss,
            elements: extractElementsFromRoot(child, cssByElementId, options),
          });
        } else if (elType === "column") {
          const settings: Record<string, unknown> = { ...dataSettings };
          const colMatch = cssClasses.find((c) => /^elementor-col-(\d+)$/.test(c));
          if (colMatch) {
            settings._column_size = Number.parseInt(colMatch.replace("elementor-col-", ""), 10);
          }
          if (cssClasses.includes("elementor-hidden-desktop")) settings.hide_desktop = true;
          if (cssClasses.includes("elementor-hidden-tablet")) settings.hide_tablet = true;
          if (cssClasses.includes("elementor-hidden-mobile")) settings.hide_mobile = true;

          out.push({
            id,
            elType: "column",
            settings: settings as never,
            cssClasses,
            scopedCss,
            elements: extractElementsFromRoot(child, cssByElementId, options),
          });
        } else if (elType === "container") {
          const settings: Record<string, unknown> = { ...dataSettings };
          if (cssClasses.includes("e-con-full")) settings.content_width = "full";
          else if (cssClasses.includes("e-con-boxed")) settings.content_width = "boxed";
          if (cssClasses.includes("e-grid")) settings.container_type = "grid";
          if (cssClasses.includes("elementor-hidden-desktop")) settings.hide_desktop = true;
          if (cssClasses.includes("elementor-hidden-tablet")) settings.hide_tablet = true;
          if (cssClasses.includes("elementor-hidden-mobile")) settings.hide_mobile = true;
          if (child.attribs?.id) settings._element_id = child.attribs.id;

          // Rewrite background_slideshow_gallery URLs through resolveMediaUrl
          if (Array.isArray(settings.background_slideshow_gallery) && options?.resolveMediaUrl) {
            settings.background_slideshow_gallery = (
              settings.background_slideshow_gallery as Array<Record<string, unknown>>
            ).map((item) => ({
              ...item,
              url:
                typeof item.url === "string"
                  ? (options.resolveMediaUrl?.(item.url) ?? item.url)
                  : item.url,
            }));
          }

          // Extract shape dividers directly attached to this container (`.e-con-full`) or its immediate `.e-con-inner` (`.e-con-boxed`)
          const directInner = child.children.find((c) => hasClass(c, "e-con-inner"));
          const directShapes = [
            ...child.children.filter((c) => hasClass(c, "elementor-shape")),
            ...(directInner
              ? directInner.children.filter((c) => hasClass(c, "elementor-shape"))
              : []),
          ];
          for (const sh of directShapes) {
            const pos = hasClass(sh, "elementor-shape-top") ? "shape_top" : "shape_bottom";
            const shapeType = sh.attribs?.["data-shape"] ?? "tilt";
            const negative = sh.attribs?.["data-negative"] === "true";
            const flip =
              hasClass(sh, "elementor-shape-flip") ||
              Boolean(dataSettings[`shape_divider_${pos === "shape_top" ? "top" : "bottom"}_flip`]);
            let color: string | undefined;
            for (const r of scopedCss) {
              if (
                r.selector.includes(
                  pos === "shape_top" ? "elementor-shape-top" : "elementor-shape-bottom",
                ) &&
                r.declarations.includes("fill:")
              ) {
                const fm = r.declarations.match(/fill\s*:\s*([^;]+)/i);
                if (fm?.[1]) color = fm[1].trim();
              }
            }
            settings[pos] = { type: shapeType, negative, flip, color };
          }

          // Extract background-image url from scopedCss if present so hero promotion can use it
          for (const rule of scopedCss) {
            const bgMatch = rule.declarations.match(
              /background-image\s*:\s*url\(\s*["']?([^)"']+)["']?\s*\)/i,
            );
            if (
              bgMatch?.[1] &&
              !rule.selector.includes("bg-overlay") &&
              !rule.selector.includes(":before")
            ) {
              settings.background_image = { url: bgMatch[1] };
              break;
            }
          }

          out.push({
            id,
            elType: "container",
            isInner: cssClasses.includes("e-child"),
            settings: settings as never,
            cssClasses,
            scopedCss,
            elements: extractElementsFromRoot(child, cssByElementId, options),
          });
        } else if (elType === "widget") {
          const rawWidgetType = child.attribs?.["data-widget_type"] ?? "unknown";
          const { widgetType, skin } = normalizeWidgetTypeAndSkin(rawWidgetType);
          const widgetSettings = extractWidgetSettingsFromDom(
            child,
            widgetType,
            dataSettings,
            options,
          );
          if (cssClasses.includes("elementor-hidden-desktop")) widgetSettings.hide_desktop = true;
          if (cssClasses.includes("elementor-hidden-tablet")) widgetSettings.hide_tablet = true;
          if (cssClasses.includes("elementor-hidden-mobile")) widgetSettings.hide_mobile = true;
          if (child.attribs?.id) widgetSettings._element_id = child.attribs.id;

          const container =
            findFirst(child, (n) => hasClass(n, "elementor-widget-container")) ?? child;
          const rawHtml =
            widgetType === "template"
              ? undefined
              : sanitizeElementorHtml(serializeInnerHtml(container), {
                  resolveHref: options?.resolveHref,
                  resolveImageSrc: options?.resolveMediaUrl,
                });

          // Nested widgets (e.g. nested-carousel, nested-tabs, nested-accordion) contain child containers
          const nestedChildren =
            widgetType === "nested-carousel"
              ? extractElementsFromRoot(child, cssByElementId, options)
              : [];

          out.push({
            id,
            elType: "widget",
            widgetType,
            skin,
            settings: widgetSettings,
            ...(rawHtml !== undefined ? { rawHtml } : {}),
            cssClasses,
            scopedCss,
            elements: nestedChildren,
          });
        }
      } else {
        walkForDirectElementorChildren(child);
      }
    }
  };

  walkForDirectElementorChildren(rootNode);
  return out;
}

function mapDomDocType(rawType: string): z.infer<typeof ElementorDocTypeSchema> {
  switch (rawType) {
    case "header":
      return "header";
    case "footer":
      return "footer";
    case "single-page":
      return "single-page";
    case "single-post":
      return "single-post";
    case "landing-page":
      return "landing-page";
    case "popup":
      return "popup";
    case "archive":
      return "archive";
    case "wp-post":
      return "wp-post";
    default:
      return "wp-page";
  }
}

export interface LiveDomExtractInput {
  slug: string;
  html: string;
  cssByPostId: Record<number, string>;
  kitId: number;
  resolveMediaUrl?: (url: string) => string;
  resolveHref?: (url: string) => string;
}

/**
 * Mode B Extractor: Split a live Elementor page HTML (with multi-root header/single/page/footer/popup
 * templates) and its `post-*.css` files into canonical, Zod-validated `ElementorDocument[]`.
 */
export function extractDocumentsFromLiveDom(input: LiveDomExtractInput): ElementorDocument[] {
  const dom = parseDom(input.html);

  // Extract page-level SEO from <head>
  const titleNode = findFirst(dom, (n) => n.name === "title");
  const metaDesc = findFirst(
    dom,
    (n) => n.name === "meta" && n.attribs?.name?.toLowerCase() === "description",
  );
  const metaRobots = findFirst(
    dom,
    (n) => n.name === "meta" && n.attribs?.name?.toLowerCase() === "robots",
  );
  const linkCanonical = findFirst(
    dom,
    (n) => n.name === "link" && n.attribs?.rel?.toLowerCase() === "canonical",
  );
  const metaOgImage = findFirst(
    dom,
    (n) => n.name === "meta" && n.attribs?.property?.toLowerCase() === "og:image",
  );
  const metaOgTitle = findFirst(
    dom,
    (n) => n.name === "meta" && n.attribs?.property?.toLowerCase() === "og:title",
  );
  const metaOgDesc = findFirst(
    dom,
    (n) => n.name === "meta" && n.attribs?.property?.toLowerCase() === "og:description",
  );
  const metaTwitterCard = findFirst(
    dom,
    (n) => n.name === "meta" && n.attribs?.name?.toLowerCase() === "twitter:card",
  );
  const jsonLdScripts = findAll(
    dom,
    (n) => n.name === "script" && n.attribs?.type?.toLowerCase() === "application/ld+json",
  );
  const rewriteJsonLdMedia = (val: unknown): unknown => {
    if (typeof val === "string") {
      return val.includes("/wp-content/uploads/") && input.resolveMediaUrl
        ? input.resolveMediaUrl(val)
        : val;
    }
    if (Array.isArray(val)) return val.map(rewriteJsonLdMedia);
    if (val && typeof val === "object") {
      const next: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
        next[k] = rewriteJsonLdMedia(v);
      }
      return next;
    }
    return val;
  };
  const jsonLd: Record<string, unknown>[] = [];
  for (const sc of jsonLdScripts) {
    try {
      const rawJson = sc.children
        .map((c) => c.data ?? "")
        .join("")
        .trim();
      if (!rawJson) continue;
      const parsed = JSON.parse(rawJson);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        jsonLd.push(rewriteJsonLdMedia(parsed) as Record<string, unknown>);
      }
    } catch {
      // ignore malformed third-party JSON-LD
    }
  }
  const bodyNode = findFirst(dom, (n) => n.name === "body");
  const bodyClasses = (bodyNode?.attribs?.class ?? "").split(/\s+/);
  const template = bodyClasses.includes("elementor-template-canvas")
    ? "elementor_canvas"
    : bodyClasses.includes("elementor-template-full-width")
      ? "elementor_header_footer"
      : "default";

  const seo = {
    title: titleNode ? getText(titleNode).trim() : input.slug,
    description: metaDesc?.attribs?.content?.trim() ?? "",
    canonical: linkCanonical?.attribs?.href
      ? normalizeAndValidateUrl(linkCanonical.attribs.href, { allowMailTelHash: false })
      : undefined,
    robots: metaRobots?.attribs?.content?.trim(),
    ogTitle: metaOgTitle?.attribs?.content?.trim(),
    ogDescription: metaOgDesc?.attribs?.content?.trim(),
    ogImage: metaOgImage?.attribs?.content
      ? (input.resolveMediaUrl?.(metaOgImage.attribs.content) ?? metaOgImage.attribs.content)
      : undefined,
    twitterCard: metaTwitterCard?.attribs?.content?.trim(),
    ...(jsonLd.length > 0 ? { jsonLd } : {}),
    sourcePlugin: "live-dom" as const,
  };

  const docRoots = findAll(
    dom,
    (n) =>
      n.type === "tag" &&
      Boolean(n.attribs?.["data-elementor-id"]) &&
      Boolean(n.attribs?.["data-elementor-type"]),
  );

  const documents: ElementorDocument[] = [];
  const seenDocIds = new Set<string>();

  for (const root of docRoots) {
    const postId = Number.parseInt(root.attribs?.["data-elementor-id"] ?? "0", 10);
    const rawType = root.attribs?.["data-elementor-type"] ?? "wp-page";
    if (!Number.isFinite(postId) || postId <= 0) continue;

    const docType = mapDomDocType(rawType);
    const documentId = `${docType}:${postId}`;
    if (seenDocIds.has(documentId)) continue;
    seenDocIds.add(documentId);

    const postCss = input.cssByPostId[postId] ?? "";
    const { byElementId, documentRules } = parsePostCssToScopedRules(postCss, {
      resolveMediaUrl: input.resolveMediaUrl,
    });

    const elements = extractElementsFromRoot(root, byElementId, {
      resolveMediaUrl: input.resolveMediaUrl,
      resolveHref: input.resolveHref,
    });

    const isPageDoc = docType === "wp-page" || docType === "wp-post" || docType === "landing-page";

    const doc = ElementorDocumentSchema.parse({
      documentId,
      postId,
      slug: isPageDoc ? input.slug : `${docType}-${postId}`,
      title: isPageDoc ? seo.title.split(" - ")[0]?.trim() || input.slug : `${docType}-${postId}`,
      docType,
      kitId: input.kitId,
      sourceMode: "live-dom",
      pageSettings: { template: isPageDoc ? template : "default" },
      seo: isPageDoc
        ? seo
        : { title: `${docType}-${postId}`, description: "", sourcePlugin: "live-dom" },
      elements,
      scopedCss: documentRules,
    });

    documents.push(doc);
  }

  return documents;
}
