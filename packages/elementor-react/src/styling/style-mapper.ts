import { sanitizeElementorCss } from "../registry/sanitize";
import {
  encodeCssUrlValue,
  isSafeCssDeclarationValue,
  isSafeCssRuleHeader,
  stripAndValidateCssSyntax,
} from "../schemas/css-security";
import type {
  ColumnSettings,
  ContainerSettings,
  ElementorDocument,
  ElementorElement,
  SectionSettings,
} from "../schemas/document";
import {
  type ElementorDimension,
  normalizeAndValidateUrl,
  type ScopedCssRule,
} from "../schemas/primitives";

export const LAYER_ORDER_PRELUDE =
  "@layer properties, theme, base, components, utilities, elementor-overrides;";

/**
 * Static literal Tailwind utility lookup tables (safe for Tailwind v4 static scanning).
 */
const COLUMN_SIZE_CLASS_MAP: Record<number, string> = {
  100: "w-full",
  66: "w-full e-tablet-up:w-2/3",
  50: "w-full e-tablet-up:w-1/2",
  33: "w-full e-tablet-up:w-1/3",
  25: "w-full e-tablet-up:w-1/4",
  20: "w-full e-tablet-up:w-1/5",
  16: "w-full e-tablet-up:w-1/6",
};

const LEGACY_COLUMN_GAP_PADDING_MAP: Record<string, string> = {
  no: "p-0",
  narrow: "p-[5px]",
  default: "p-[10px]",
  extended: "p-[15px]",
  wide: "p-[20px]",
  wider: "p-[30px]",
};

export function getVisibilityClasses(
  settings: {
    hide_desktop?: boolean;
    hide_tablet?: boolean;
    hide_mobile?: boolean;
  },
  cssClasses: string[] = [],
): string {
  const classes: string[] = [];
  const hasDesktopHide = settings.hide_desktop || cssClasses.includes("elementor-hidden-desktop");
  const hasTabletHide = settings.hide_tablet || cssClasses.includes("elementor-hidden-tablet");
  const hasMobileHide = settings.hide_mobile || cssClasses.includes("elementor-hidden-mobile");

  // Important utilities guarantee @layer utilities beats any display rule in @layer elementor-overrides
  if (hasDesktopHide) classes.push("e-desktop:hidden!");
  if (hasTabletHide) classes.push("e-tablet:hidden!");
  if (hasMobileHide) classes.push("e-mobile:hidden!");

  return classes.join(" ");
}

export function getSectionClasses(settings: SectionSettings, cssClasses: string[] = []): string {
  const classes = ["elementor-section-base"];
  if (settings.height === "full" || cssClasses.includes("elementor-section-height-full")) {
    classes.push("min-h-screen flex items-center");
  }
  const vis = getVisibilityClasses(settings, cssClasses);
  if (vis) classes.push(vis);
  return classes.join(" ");
}

export function getSectionContainerClasses(
  settings: SectionSettings,
  cssClasses: string[] = [],
): string {
  const classes = ["elementor-container-base"];
  if (settings.layout === "full_width" || cssClasses.includes("elementor-section-full_width")) {
    classes.push("w-full max-w-none");
  } else {
    // w-full prevents shrink-wrap inside min-h-screen flex items-center sections
    classes.push("w-full max-w-[1140px] mx-auto");
  }
  if (settings.reverse_order_mobile || cssClasses.includes("elementor-reverse-mobile")) {
    classes.push("e-mobile:flex-col-reverse");
  }
  if (settings.reverse_order_tablet || cssClasses.includes("elementor-reverse-tablet")) {
    // Tablet columns stay side-by-side via e-tablet-up:w-*, so reverse row order rather than stacking
    classes.push("e-tablet:flex-row-reverse");
  }
  return classes.join(" ");
}

export function getColumnClasses(settings: ColumnSettings, cssClasses: string[] = []): string {
  const classes = ["elementor-column-base"];
  const size = settings._column_size ?? 100;
  const colClass =
    COLUMN_SIZE_CLASS_MAP[size] ??
    (cssClasses.includes("elementor-col-50")
      ? COLUMN_SIZE_CLASS_MAP[50]
      : cssClasses.includes("elementor-col-33")
        ? COLUMN_SIZE_CLASS_MAP[33]
        : cssClasses.includes("elementor-col-66")
          ? COLUMN_SIZE_CLASS_MAP[66]
          : cssClasses.includes("elementor-col-25")
            ? COLUMN_SIZE_CLASS_MAP[25]
            : COLUMN_SIZE_CLASS_MAP[100]);

  if (colClass) classes.push(colClass);
  const vis = getVisibilityClasses(settings, cssClasses);
  if (vis) classes.push(vis);
  return classes.join(" ");
}

export function getColumnWrapGapClass(sectionGap: SectionSettings["gap"]): string {
  return LEGACY_COLUMN_GAP_PADDING_MAP[sectionGap ?? "default"] ?? "p-[10px]";
}

export function getContainerClasses(
  settings: ContainerSettings,
  cssClasses: string[] = [],
  isInner = false,
): string {
  const isGrid = settings.container_type === "grid" || cssClasses.includes("e-grid");
  const isFull = settings.content_width === "full" || cssClasses.includes("e-con-full");
  const classes = [
    "e-con",
    isGrid ? "e-grid" : "e-flex",
    isFull ? "e-con-full" : "e-con-boxed",
    isInner || cssClasses.includes("e-child") ? "e-child" : "e-parent",
  ];
  const vis = getVisibilityClasses(settings, cssClasses);
  if (vis) classes.push(vis);
  return classes.join(" ");
}

function formatDimension(dim: ElementorDimension | undefined): string | undefined {
  if (!dim) return undefined;
  const { top, right, bottom, left, unit } = dim;
  const hasAny = [top, right, bottom, left].some((v) => v !== undefined && v !== "");
  if (!hasAny) return undefined;
  const rawUnit = typeof unit === "string" ? unit.trim() : "px";
  const u = /^(?:px|em|rem|%|vw|vh|vmin|vmax|ch|ex|svh|lvh|dvh|fr)$/i.test(rawUnit)
    ? rawUnit
    : "px";
  const fmt = (v: string | number | undefined) => {
    if (v === undefined || v === "") return "0";
    if (typeof v === "number") return Number.isFinite(v) ? (v === 0 ? "0" : `${v}${u}`) : "0";
    const trimmed = v.trim();
    if (!trimmed || trimmed === "0") return "0";
    if (/^-?\d+(\.\d+)?$/.test(trimmed)) return `${trimmed}${u}`;
    return /^-?\d+(\.\d+)?(?:px|em|rem|%|vw|vh|vmin|vmax|ch|ex|svh|lvh|dvh)$|^auto$/i.test(trimmed)
      ? trimmed
      : "0";
  };
  return `${fmt(top)} ${fmt(right)} ${fmt(bottom)} ${fmt(left)}`;
}

function splitTopLevelSelectors(selectorList: string): string[] {
  const parts: string[] = [];
  let cur = "";
  let inSingle = false;
  let inDouble = false;
  let parenDepth = 0;
  let bracketDepth = 0;
  for (let i = 0; i < selectorList.length; i++) {
    const ch = selectorList[i] ?? "";
    if ((inSingle || inDouble) && ch === "\\" && i + 1 < selectorList.length) {
      cur += ch + (selectorList[i + 1] ?? "");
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
      if (ch === "(") parenDepth++;
      else if (ch === ")") parenDepth = Math.max(0, parenDepth - 1);
      else if (ch === "[") bracketDepth++;
      else if (ch === "]") bracketDepth = Math.max(0, bracketDepth - 1);
      else if (ch === "," && parenDepth === 0 && bracketDepth === 0) {
        parts.push(cur.trim());
        cur = "";
        continue;
      }
    }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

/**
 * Strip all parenthesized functional pseudo-class/pseudo-element argument blocks
 * (e.g. `:not(...)`, `:is(...)`, `:where(...)`, `:has(...)`, `:-webkit-any(...)`,
 * `:nth-child(n of ...)`) and quoted attribute values outside `[data-el-id="..."]`
 * / `[data-el-global="..."]` so a selector cannot spoof scope ownership.
 */
function stripSpoofableSelectorParts(singleSelector: string): string {
  let out = "";
  for (let i = 0; i < singleSelector.length; ) {
    // Strip any top-level parenthesized argument list (respecting quotes & escapes)
    if (singleSelector[i] === "(") {
      let j = i + 1;
      let depth = 1;
      let inS = false;
      let inD = false;
      while (j < singleSelector.length && depth > 0) {
        const c = singleSelector[j] ?? "";
        if ((inS || inD) && c === "\\") {
          j += 2;
          continue;
        }
        if (c === "'" && !inD) inS = !inS;
        else if (c === '"' && !inS) inD = !inD;
        else if (!inS && !inD) {
          if (c === "(") depth++;
          else if (c === ")") depth--;
        }
        j++;
      }
      i = j;
      continue;
    }
    // Strip attribute selector values except data-el-id and data-el-global
    if (singleSelector[i] === "[") {
      let j = i + 1;
      let inS = false;
      let inD = false;
      while (j < singleSelector.length) {
        const c = singleSelector[j] ?? "";
        if ((inS || inD) && c === "\\") {
          j += 2;
          continue;
        }
        if (c === "'" && !inD) inS = !inS;
        else if (c === '"' && !inS) inD = !inD;
        else if (!inS && !inD && c === "]") {
          j++;
          break;
        }
        j++;
      }
      const attrChunk = singleSelector.slice(i, j);
      if (/^\[data-el-(?:id|global)="[a-zA-Z0-9_-]+"\]$/.test(attrChunk)) {
        out += attrChunk;
      }
      i = j;
      continue;
    }
    out += singleSelector[i];
    i++;
  }
  return out;
}

function isScopedSelectorForElement(selector: string, elementId?: string): boolean {
  const parts = splitTopLevelSelectors(selector);
  if (parts.length === 0) return false;
  return parts.every((part) => {
    const cleaned = stripSpoofableSelectorParts(part);
    if (elementId) {
      return cleaned.includes(`[data-el-id="${elementId}"]`);
    }
    return (
      cleaned.includes('[data-el-id="') ||
      cleaned.includes('[data-el-global="') ||
      cleaned.includes("#elementor-popup-modal-") ||
      cleaned.includes(".elementor-kit")
    );
  });
}

/**
 * Verify that EVERY rule inside an element's sanitized `custom_css` targets `[data-el-id="<id>"]`
 * (recursing into `@media` blocks and rejecting any unscoped rule, string spoof, or non-`@media` at-rule).
 */
function isElementCustomCssFullyScoped(css: string, elementId: string): boolean {
  let i = 0;
  let ruleCount = 0;

  while (i < css.length) {
    while (i < css.length && /\s/.test(css[i] ?? "")) i++;
    if (i >= css.length) break;

    const headerStart = i;
    let inS = false;
    let inD = false;
    while (i < css.length) {
      const c = css[i] ?? "";
      if ((inS || inD) && c === "\\") {
        i += 2;
        continue;
      }
      if (c === "'" && !inD) inS = !inS;
      else if (c === '"' && !inS) inD = !inD;
      else if (!inS && !inD && (c === "{" || c === ";")) break;
      i++;
    }
    if (i >= css.length || css[i] !== "{") return false;
    const header = css.slice(headerStart, i).trim();
    i++; // consume '{'

    const bodyStart = i;
    let depth = 1;
    inS = false;
    inD = false;
    while (i < css.length && depth > 0) {
      const c = css[i] ?? "";
      if ((inS || inD) && c === "\\") {
        i += 2;
        continue;
      }
      if (c === "'" && !inD) inS = !inS;
      else if (c === '"' && !inS) inD = !inD;
      else if (!inS && !inD) {
        if (c === "{") depth++;
        else if (c === "}") depth--;
      }
      i++;
    }
    if (depth !== 0) return false;
    const body = css.slice(bodyStart, i - 1).trim();
    ruleCount++;

    if (header.startsWith("@")) {
      if (!/^@media\b/i.test(header)) return false;
      const mediaCond = header.slice(6).trim();
      if (!isSafeCssRuleHeader(mediaCond, "media")) return false;
      if (!isElementCustomCssFullyScoped(body, elementId)) return false;
    } else {
      if (!isSafeCssRuleHeader(header, "selector")) return false;
      if (!isScopedSelectorForElement(header, elementId)) return false;
      if (
        !stripAndValidateCssSyntax(body, { declarationsOnly: true, rejectUnquotedAt: true }).valid
      ) {
        return false;
      }
    }
  }

  return ruleCount > 0;
}

function safeCssProp(prop: string, rawVal: string | undefined): string | undefined {
  if (!rawVal) return undefined;
  const trimmed = rawVal.trim();
  if (!isSafeCssDeclarationValue(trimmed)) return undefined;
  return `${prop}: ${trimmed};`;
}

/**
 * Strip `background-image` (and `url(...)` inside shorthand `background:`) from CSS declarations
 * for sections promoted to an SSR hero `<img>` so mobile browsers never double-fetch both CSS url(...) and `<img srcSet>`.
 */
function stripBackgroundImageDeclaration(declarations: string): string {
  return declarations
    .replace(/background-image\s*:[^;]+;?/gi, "")
    .replace(/(background\s*:[^;]*)url\([^)]*\)/gi, "$1none")
    .trim();
}

/**
 * Collect, sanitize, and deduplicate all scoped CSS rules for an ElementorDocument
 * (and optional element inline settings from Mode A) into a single deterministic `@layer elementor-overrides` stylesheet.
 */
export function buildDocumentScopedCss(
  doc: ElementorDocument,
  options?: {
    resolveMediaUrl?: (url: string) => string;
    promotedHeroSectionIds?: Set<string>;
  },
): string {
  const desktopRules: string[] = [];
  const tabletRules: string[] = [];
  const mobileRules: string[] = [];
  const customRules: string[] = [];
  const seen = new Set<string>();

  const pushRule = (
    bucket: string[],
    selector: string,
    declarations: string,
    media?: string,
    requiredElementId?: string,
  ) => {
    const safeSel = selector.trim();
    if (!isSafeCssRuleHeader(safeSel, "selector")) return;
    if (!isScopedSelectorForElement(safeSel, requiredElementId)) return;
    const safeMedia = media?.trim();
    if (safeMedia && !isSafeCssRuleHeader(safeMedia, "media")) return;

    const cleanDecl = sanitizeElementorCss(declarations, {
      resolveMediaUrl: options?.resolveMediaUrl,
      declarationsOnly: true,
    })
      .replace(
        /font-family\s*:\s*["']?Georgia["']?\s*,\s*sans-serif/gi,
        'font-family: Georgia, "Times New Roman", Times, serif',
      )
      .trim();
    if (!cleanDecl) return;
    const ruleText = safeMedia
      ? `@media ${safeMedia} { ${safeSel} { ${cleanDecl} } }`
      : `${safeSel} { ${cleanDecl} }`;
    if (seen.has(ruleText)) return;
    seen.add(ruleText);
    bucket.push(ruleText);
  };

  const ingestScopedRules = (rules: ScopedCssRule[], elementId?: string) => {
    for (const rule of rules) {
      let isPromotedHero = elementId
        ? Boolean(options?.promotedHeroSectionIds?.has(elementId))
        : false;
      if (!isPromotedHero && !elementId && options?.promotedHeroSectionIds?.size) {
        for (const pid of options.promotedHeroSectionIds) {
          if (rule.selector.includes(`[data-el-id="${pid}"]`)) {
            isPromotedHero = true;
            break;
          }
        }
      }
      let decls = rule.declarations;
      if (
        isPromotedHero &&
        !rule.selector.includes("bg-overlay") &&
        !rule.selector.includes(":before")
      ) {
        decls = stripBackgroundImageDeclaration(decls);
      }
      if (!decls) continue;
      const media = rule.media?.trim();
      if (media && /max-width:\s*767px/.test(media)) {
        pushRule(mobileRules, rule.selector, decls, media, elementId);
      } else if (media && /max-width:\s*1024px/.test(media)) {
        pushRule(tabletRules, rule.selector, decls, media, elementId);
      } else {
        pushRule(desktopRules, rule.selector, decls, media, elementId);
      }
    }
  };

  const emitShapeRules = (
    sel: string,
    elId: string,
    pos: "top" | "bottom",
    shape?: {
      color?: string;
      width?: { size?: number; unit: string };
      height?: { size?: number; unit: string };
      height_tablet?: { size?: number; unit: string };
      height_mobile?: { size?: number; unit: string };
    },
  ) => {
    if (!shape) return;
    const shapeSel = `${sel} > [data-el-part="shape-${pos}"]`;
    const fillDecl = safeCssProp("fill", shape.color);
    if (fillDecl) {
      pushRule(desktopRules, `${shapeSel} .elementor-shape-fill`, fillDecl, undefined, elId);
    }
    const svgDecls: string[] = [];
    if (shape.width?.size !== undefined && Number.isFinite(shape.width.size)) {
      svgDecls.push(`width: calc(${shape.width.size}${shape.width.unit} + 1.3px);`);
    }
    if (shape.height?.size !== undefined && Number.isFinite(shape.height.size)) {
      svgDecls.push(`height: ${shape.height.size}${shape.height.unit};`);
    }
    if (svgDecls.length > 0) {
      pushRule(desktopRules, `${shapeSel} svg`, svgDecls.join(" "), undefined, elId);
    }
    if (shape.height_tablet?.size !== undefined && Number.isFinite(shape.height_tablet.size)) {
      pushRule(
        tabletRules,
        `${shapeSel} svg`,
        `height: ${shape.height_tablet.size}${shape.height_tablet.unit};`,
        "(max-width: 1024px)",
        elId,
      );
    }
    if (shape.height_mobile?.size !== undefined && Number.isFinite(shape.height_mobile.size)) {
      pushRule(
        mobileRules,
        `${shapeSel} svg`,
        `height: ${shape.height_mobile.size}${shape.height_mobile.unit};`,
        "(max-width: 767px)",
        elId,
      );
    }
  };

  const walk = (el: ElementorElement) => {
    const sel = `[data-el-id="${el.id}"]`;

    // Mode A responsive column widths in strict desktop -> tablet -> mobile order
    if (el.elType === "column") {
      if (el.settings._inline_size !== undefined) {
        pushRule(desktopRules, sel, `width: ${el.settings._inline_size}%;`, "(min-width: 768px)");
      }
      if (el.settings._inline_size_tablet !== undefined) {
        pushRule(
          tabletRules,
          sel,
          `width: ${el.settings._inline_size_tablet}%;`,
          "(min-width: 768px) and (max-width: 1024px)",
        );
      }
      if (el.settings._inline_size_mobile !== undefined) {
        pushRule(
          mobileRules,
          sel,
          `width: ${el.settings._inline_size_mobile}%;`,
          "(max-width: 767px)",
        );
      }
    }

    // Mode A section boxed content_width, background, padding, margin
    if (el.elType === "section") {
      if (el.settings.content_width?.size !== undefined) {
        pushRule(
          desktopRules,
          `${sel} > [data-el-part="container"]`,
          `max-width: ${el.settings.content_width.size}${el.settings.content_width.unit};`,
        );
      }
      const pad = formatDimension(el.settings.padding);
      if (pad) pushRule(desktopRules, sel, `padding: ${pad};`);
      const padT = formatDimension(el.settings.padding_tablet as ElementorDimension | undefined);
      if (padT) pushRule(tabletRules, sel, `padding: ${padT};`, "(max-width: 1024px)");
      const padM = formatDimension(el.settings.padding_mobile as ElementorDimension | undefined);
      if (padM) pushRule(mobileRules, sel, `padding: ${padM};`, "(max-width: 767px)");
      const mar = formatDimension(el.settings.margin);
      if (mar) pushRule(desktopRules, sel, `margin: ${mar};`);
      const marT = formatDimension(el.settings.margin_tablet);
      if (marT) pushRule(tabletRules, sel, `margin: ${marT};`, "(max-width: 1024px)");
      const marM = formatDimension(el.settings.margin_mobile);
      if (marM) pushRule(mobileRules, sel, `margin: ${marM};`, "(max-width: 767px)");

      const bgColorDecl = safeCssProp("background-color", el.settings.background_color);
      if (bgColorDecl) {
        pushRule(desktopRules, sel, bgColorDecl, undefined, el.id);
      }
      if (el.settings.background_image?.url && !options?.promotedHeroSectionIds?.has(el.id)) {
        const rawBg = options?.resolveMediaUrl
          ? options.resolveMediaUrl(el.settings.background_image.url)
          : el.settings.background_image.url;
        const bgUrl = normalizeAndValidateUrl(rawBg, { allowMailTelHash: false });
        if (bgUrl) {
          const bgPos = safeCssProp(
            "background-position",
            el.settings.background_position ?? "center center",
          );
          const bgRep = safeCssProp(
            "background-repeat",
            el.settings.background_repeat ?? "no-repeat",
          );
          const bgSize = safeCssProp("background-size", el.settings.background_size ?? "cover");
          const decls = [
            `background-image: url("${encodeCssUrlValue(bgUrl)}");`,
            bgPos,
            bgRep,
            bgSize,
          ]
            .filter(Boolean)
            .join(" ");
          pushRule(desktopRules, sel, decls, undefined, el.id);
        }
      }
      const overlayDecl = safeCssProp("background-color", el.settings.background_overlay_color);
      if (overlayDecl) {
        const op = el.settings.background_overlay_opacity?.size ?? 0.5;
        pushRule(
          desktopRules,
          `${sel} > [data-el-part="bg-overlay"]`,
          `${overlayDecl} opacity: ${Number.isFinite(op) ? op : 0.5};`,
          undefined,
          el.id,
        );
      }
      if (el.settings.z_index !== undefined && Number.isFinite(el.settings.z_index)) {
        pushRule(desktopRules, sel, `z-index: ${el.settings.z_index};`, undefined, el.id);
      }

      // Emit responsive shape divider heights/colors in @layer elementor-overrides instead of inline styles
      if (el.settings.shape_divider_top || el.settings.shape_top) {
        emitShapeRules(sel, el.id, "top", {
          color: el.settings.shape_divider_top_color ?? el.settings.shape_top?.color,
          width: el.settings.shape_divider_top_width ?? el.settings.shape_top?.width,
          height: el.settings.shape_divider_top_height ?? el.settings.shape_top?.height,
          height_tablet:
            el.settings.shape_divider_top_height_tablet ?? el.settings.shape_top?.height_tablet,
          height_mobile:
            el.settings.shape_divider_top_height_mobile ?? el.settings.shape_top?.height_mobile,
        });
      }
      if (el.settings.shape_divider_bottom || el.settings.shape_bottom) {
        emitShapeRules(sel, el.id, "bottom", {
          color: el.settings.shape_divider_bottom_color ?? el.settings.shape_bottom?.color,
          width: el.settings.shape_divider_bottom_width ?? el.settings.shape_bottom?.width,
          height: el.settings.shape_divider_bottom_height ?? el.settings.shape_bottom?.height,
          height_tablet:
            el.settings.shape_divider_bottom_height_tablet ??
            el.settings.shape_bottom?.height_tablet,
          height_mobile:
            el.settings.shape_divider_bottom_height_mobile ??
            el.settings.shape_bottom?.height_mobile,
        });
      }
    }

    // Mode A modern Flexbox/Grid Container settings (emit CSS custom properties so boxed `.e-con-inner` inherits cleanly)
    if (el.elType === "container") {
      if (el.settings.boxed_width?.size !== undefined) {
        pushRule(
          desktopRules,
          sel,
          `--content-width: ${el.settings.boxed_width.size}${el.settings.boxed_width.unit};`,
          undefined,
          el.id,
        );
      }
      const fd = safeCssProp("--flex-direction", el.settings.flex_direction);
      if (fd) pushRule(desktopRules, sel, fd, undefined, el.id);
      const fw = safeCssProp("--flex-wrap", el.settings.flex_wrap);
      if (fw) pushRule(desktopRules, sel, fw, undefined, el.id);
      const jc = safeCssProp("--justify-content", el.settings.flex_justify_content);
      if (jc) pushRule(desktopRules, sel, jc, undefined, el.id);
      const ai = safeCssProp("--align-items", el.settings.flex_align_items);
      if (ai) pushRule(desktopRules, sel, ai, undefined, el.id);
      if (el.settings.flex_gap?.size !== undefined) {
        const g = `${el.settings.flex_gap.size}${el.settings.flex_gap.unit}`;
        pushRule(
          desktopRules,
          sel,
          `--gap: ${g}; --row-gap: ${g}; --column-gap: ${g};`,
          undefined,
          el.id,
        );
      }
      const pad = formatDimension(el.settings.padding);
      if (pad) pushRule(desktopRules, sel, `padding: ${pad};`, undefined, el.id);
      const padT = formatDimension(el.settings.padding_tablet);
      if (padT) pushRule(tabletRules, sel, `padding: ${padT};`, "(max-width: 1024px)", el.id);
      const padM = formatDimension(el.settings.padding_mobile);
      if (padM) pushRule(mobileRules, sel, `padding: ${padM};`, "(max-width: 767px)", el.id);
      const mar = formatDimension(el.settings.margin);
      if (mar) pushRule(desktopRules, sel, `margin: ${mar};`, undefined, el.id);
      const marT = formatDimension(el.settings.margin_tablet);
      if (marT) pushRule(tabletRules, sel, `margin: ${marT};`, "(max-width: 1024px)", el.id);
      const marM = formatDimension(el.settings.margin_mobile);
      if (marM) pushRule(mobileRules, sel, `margin: ${marM};`, "(max-width: 767px)", el.id);
      const cBg = safeCssProp("background-color", el.settings.background_color);
      if (cBg) pushRule(desktopRules, sel, cBg, undefined, el.id);
      if (el.settings.background_image?.url && !options?.promotedHeroSectionIds?.has(el.id)) {
        const rawBg = options?.resolveMediaUrl
          ? options.resolveMediaUrl(el.settings.background_image.url)
          : el.settings.background_image.url;
        const bgUrl = normalizeAndValidateUrl(rawBg, { allowMailTelHash: false });
        if (bgUrl) {
          const bgPos = safeCssProp(
            "background-position",
            el.settings.background_position ?? "center center",
          );
          const bgRep = safeCssProp(
            "background-repeat",
            el.settings.background_repeat ?? "no-repeat",
          );
          const bgSize = safeCssProp("background-size", el.settings.background_size ?? "cover");
          const decls = [
            `background-image: url("${encodeCssUrlValue(bgUrl)}");`,
            bgPos,
            bgRep,
            bgSize,
          ]
            .filter(Boolean)
            .join(" ");
          pushRule(desktopRules, sel, decls, undefined, el.id);
        }
      }
      if (el.settings.shape_divider_top || el.settings.shape_top) {
        emitShapeRules(sel, el.id, "top", {
          color: el.settings.shape_divider_top_color ?? el.settings.shape_top?.color,
          width: el.settings.shape_divider_top_width ?? el.settings.shape_top?.width,
          height: el.settings.shape_divider_top_height ?? el.settings.shape_top?.height,
          height_tablet:
            el.settings.shape_divider_top_height_tablet ?? el.settings.shape_top?.height_tablet,
          height_mobile:
            el.settings.shape_divider_top_height_mobile ?? el.settings.shape_top?.height_mobile,
        });
      }
      if (el.settings.shape_divider_bottom || el.settings.shape_bottom) {
        emitShapeRules(sel, el.id, "bottom", {
          color: el.settings.shape_divider_bottom_color ?? el.settings.shape_bottom?.color,
          width: el.settings.shape_divider_bottom_width ?? el.settings.shape_bottom?.width,
          height: el.settings.shape_divider_bottom_height ?? el.settings.shape_bottom?.height,
          height_tablet:
            el.settings.shape_divider_bottom_height_tablet ??
            el.settings.shape_bottom?.height_tablet,
          height_mobile:
            el.settings.shape_divider_bottom_height_mobile ??
            el.settings.shape_bottom?.height_mobile,
        });
      }
    }

    // Mode B extracted scopedCss rules
    if (el.scopedCss.length > 0) {
      ingestScopedRules(el.scopedCss, el.id);
    }

    // Per-element custom_css emitted last — fail-closed unless EVERY rule is scoped to `[data-el-id="<id>"]`
    const rawCustomCss =
      typeof el.settings.custom_css === "string" ? el.settings.custom_css : undefined;
    if (rawCustomCss) {
      const safeCss = sanitizeElementorCss(rawCustomCss, {
        elementId: el.id,
        resolveMediaUrl: options?.resolveMediaUrl,
      });
      if (safeCss && isElementCustomCssFullyScoped(safeCss, el.id) && !seen.has(safeCss)) {
        seen.add(safeCss);
        customRules.push(safeCss);
      }
    }

    for (const child of el.elements) {
      walk(child);
    }
  };

  // Document-level scopedCss (from Mode B post-*.css)
  if (doc.scopedCss.length > 0) {
    ingestScopedRules(doc.scopedCss);
  }

  for (const el of doc.elements) {
    walk(el);
  }

  if (doc.customCss) {
    const safeDocCss = sanitizeElementorCss(doc.customCss, {
      resolveMediaUrl: options?.resolveMediaUrl,
    });
    if (safeDocCss && !seen.has(safeDocCss)) {
      seen.add(safeDocCss);
      customRules.push(safeDocCss);
    }
  }

  const allRules = [...desktopRules, ...tabletRules, ...mobileRules, ...customRules];
  if (allRules.length === 0) return "";

  return `${LAYER_ORDER_PRELUDE}\n@layer elementor-overrides {\n${allRules.join("\n")}\n}`;
}
