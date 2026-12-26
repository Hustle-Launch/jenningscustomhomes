import { z } from "zod";
import {
  hasBlockedCssPattern,
  isSafeCssRuleHeader,
  stripAndValidateCssSyntax,
} from "./css-security";

/**
 * Coerce PHP empty-array `[]` serialized where an object `{}` is expected.
 */
export function phpRecord<T extends z.ZodType>(schema: T) {
  return z.preprocess((val) => {
    if (Array.isArray(val) && val.length === 0) return {};
    if (val === null || val === undefined) return {};
    return val;
  }, schema);
}

/**
 * Coerce Elementor boolean representations ("yes", "on", "1", 1, true vs "", "no", "off", "0", 0, false, null).
 */
export const ElementorBoolSchema = z.preprocess((val) => {
  if (typeof val === "boolean") return val;
  if (typeof val === "number") return Number.isFinite(val) && val !== 0;
  if (typeof val === "string") {
    const normalized = val.trim().toLowerCase();
    if (
      normalized === "yes" ||
      normalized === "true" ||
      normalized === "on" ||
      normalized === "1"
    ) {
      return true;
    }
    return false;
  }
  return false;
}, z.boolean());

/**
 * Coerce Elementor numeric values where empty/whitespace string `""` or `null` means unset (`undefined`).
 * Non-numeric values pass through untouched so Zod validation surfaces schema drift cleanly.
 */
export const ElementorNumberSchema = z.preprocess((val) => {
  if (val === null || val === undefined) return undefined;
  if (typeof val === "number") return Number.isFinite(val) ? val : val;
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (trimmed === "") return undefined;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : val;
  }
  return val;
}, z.number().optional());

export const ElementIdSchema = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{1,64}$/, "Elementor element id must match /^[a-zA-Z0-9_-]{1,64}$/");

export const CssUnitSchema = z.preprocess(
  (val) => (val === null || val === undefined || val === "" ? "px" : val),
  z
    .string()
    .regex(/^(?:px|em|rem|%|vw|vh|vmin|vmax|ch|ex|svh|lvh|dvh|fr|deg|rad|grad|turn|custom)$/i)
    .default("px"),
);

const NullableDimSideSchema = z.preprocess(
  (val) => (val === null ? undefined : val),
  z.union([z.string(), z.number()]).optional(),
);

export const DimensionSchema = phpRecord(
  z.looseObject({
    unit: CssUnitSchema.default("px"),
    top: NullableDimSideSchema,
    right: NullableDimSideSchema,
    bottom: NullableDimSideSchema,
    left: NullableDimSideSchema,
    isLinked: ElementorBoolSchema.optional(),
  }),
);
export type ElementorDimension = z.infer<typeof DimensionSchema>;

export const SliderSchema = phpRecord(
  z.looseObject({
    unit: CssUnitSchema.default("px"),
    size: ElementorNumberSchema,
    sizes: z.preprocess(
      (v) => (v === null || (Array.isArray(v) && v.length === 0) ? {} : v),
      z.record(z.string(), z.union([z.number(), z.string()])).optional(),
    ),
  }),
);
export type ElementorSlider = z.infer<typeof SliderSchema>;

/**
 * Normalize malformed double-scheme URLs (e.g., `http://https://...`) and reject dangerous schemes.
 */
export function normalizeAndValidateUrl(
  rawUrl: string | undefined,
  options: { allowMailTelHash?: boolean } = {},
): string {
  if (!rawUrl) return "";
  const allowMailTelHash = options.allowMailTelHash ?? true;

  // Strip ASCII control characters and surrounding whitespace before scheme checks
  let cleaned = "";
  for (let i = 0; i < rawUrl.length; i++) {
    const code = rawUrl.charCodeAt(i);
    if (code >= 0x20 && code !== 0x7f) {
      cleaned += rawUrl[i];
    }
  }
  cleaned = cleaned.trim();
  if (!cleaned) return "";

  // Fix WordPress/Elementor repeated-scheme bugs like `http://https://example.com`
  cleaned = cleaned.replace(/^(?:https?:\/\/)+(https?:\/\/)/i, "$1");

  // Reject protocol-relative URLs (`//evil.com`, `/\evil.com`, `\\evil.com`, `\evil.com`)
  if (/^[/\\]{2}/.test(cleaned) || cleaned.startsWith("\\")) return "";

  const sanitizeRelativeUrl = (rel: string): string => {
    if (/[\\<>]/.test(rel)) return "";
    // Reject C1 controls
    for (let i = 0; i < rel.length; i++) {
      const c = rel.charCodeAt(i);
      if (c >= 0x80 && c <= 0x9f) return "";
    }
    return rel
      .replace(/"/g, "%22")
      .replace(/'/g, "%27")
      .replace(/\(/g, "%28")
      .replace(/\)/g, "%29")
      .replace(/\s/g, "%20");
  };

  // Allow safe relative paths (`^/(?![/\\])`, `./`, `../`, `?query`) and optional fragment anchors
  if (cleaned.startsWith("/")) return sanitizeRelativeUrl(cleaned);
  if (cleaned.startsWith("./") || cleaned.startsWith("../") || cleaned.startsWith("?"))
    return sanitizeRelativeUrl(cleaned);
  if (allowMailTelHash && cleaned.startsWith("#")) return sanitizeRelativeUrl(cleaned);

  const schemeMatch = cleaned.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
  if (!schemeMatch) {
    return "";
  }
  const scheme = schemeMatch[1]?.toLowerCase() ?? "";
  if (scheme === "https" || scheme === "http") {
    if (!/^https?:\/\/[^/\\]/i.test(cleaned)) return "";
    try {
      const parsed = new URL(cleaned);
      if (!parsed.hostname || (parsed.protocol !== "https:" && parsed.protocol !== "http:")) {
        return "";
      }
      return parsed.href;
    } catch {
      return "";
    }
  }
  if (allowMailTelHash && scheme === "mailto") {
    const rest = cleaned.slice("mailto:".length).trim();
    const addrPart = rest.split("?")[0] ?? "";
    if (!addrPart || !/^[^\s@<>\\"']+@[^\s@<>\\"']+$/.test(addrPart) || /[\\<>"'\s]/.test(rest)) {
      return "";
    }
    return `mailto:${rest}`;
  }
  if (allowMailTelHash && scheme === "tel") {
    const rest = cleaned.slice("tel:".length).trim();
    if (!rest || !/[0-9]/.test(rest) || !/^[0-9+().\s-]{3,32}$/.test(rest)) return "";
    return `tel:${rest.replace(/\s+/g, "")}`;
  }
  return "";
}

export const SafeNavUrlSchema = z.preprocess(
  (val) => (val === null || val === undefined ? "" : val),
  z
    .string()
    .default("")
    .transform((u) => normalizeAndValidateUrl(u, { allowMailTelHash: true })),
);

export const SafeMediaUrlSchema = z.preprocess(
  (val) => (val === null || val === undefined ? "" : val),
  z
    .string()
    .default("")
    .transform((u) => normalizeAndValidateUrl(u, { allowMailTelHash: false })),
);

const SAFE_CUSTOM_ATTR_KEY = /^(?:data-[a-z0-9_-]+|aria-[a-z0-9_-]+|title|download)$/i;

/**
 * Parse Elementor `custom_attributes` (`key|value,key2|value2`) using a strict allowlist.
 * Blocks `on*`, `style`, `formAction`, `dangerouslySetInnerHTML`, etc.
 */
export function parseSafeCustomAttributes(raw?: string): Record<string, string> {
  if (!raw) return {};
  const result: Record<string, string> = {};
  for (const pair of raw.split(",")) {
    const [rawKey, ...rest] = pair.split("|");
    const key = rawKey?.trim() ?? "";
    if (!key || !SAFE_CUSTOM_ATTR_KEY.test(key)) continue;
    const val = rest.join("|").trim();
    result[key.toLowerCase()] = val;
  }
  return result;
}

export const LinkSchema = phpRecord(
  z.looseObject({
    url: SafeNavUrlSchema,
    is_external: ElementorBoolSchema.optional(),
    nofollow: ElementorBoolSchema.optional(),
    custom_attributes: z.string().optional(),
  }),
);
export type ElementorLink = z.infer<typeof LinkSchema>;

export const MediaSchema = phpRecord(
  z.looseObject({
    id: z.preprocess(
      (val) => (val === null ? undefined : val),
      z.union([z.number(), z.string()]).optional(),
    ),
    url: SafeMediaUrlSchema,
    alt: z.preprocess((val) => (val === null ? undefined : val), z.string().optional()),
    source: z.preprocess((val) => (val === null ? undefined : val), z.string().optional()),
    width: ElementorNumberSchema,
    height: ElementorNumberSchema,
  }),
);
export type ElementorMedia = z.infer<typeof MediaSchema>;

export const IconValueSchema = phpRecord(
  z.looseObject({
    value: z.union([z.string(), z.record(z.string(), z.unknown())]).optional(),
    library: z.string().optional(),
  }),
);
export type ElementorIconValue = z.infer<typeof IconValueSchema>;

export const TypographySettingsSchema = phpRecord(
  z.looseObject({
    typography_typography: z.string().optional(),
    typography_font_family: z.string().optional(),
    typography_font_size: SliderSchema.optional(),
    typography_font_size_tablet: SliderSchema.optional(),
    typography_font_size_mobile: SliderSchema.optional(),
    typography_font_weight: z.union([z.string(), z.number()]).optional(),
    typography_text_transform: z.string().optional(),
    typography_font_style: z.string().optional(),
    typography_text_decoration: z.string().optional(),
    typography_line_height: SliderSchema.optional(),
    typography_letter_spacing: SliderSchema.optional(),
  }),
);

export const BackgroundSettingsShape = {
  background_background: z.string().optional(),
  background_color: z.string().optional(),
  background_color_b: z.string().optional(),
  background_gradient_angle: SliderSchema.optional(),
  background_image: MediaSchema.optional(),
  background_position: z.string().optional(),
  background_repeat: z.string().optional(),
  background_size: z.string().optional(),
  background_overlay_background: z.string().optional(),
  background_overlay_color: z.string().optional(),
  background_overlay_opacity: SliderSchema.optional(),
  background_slideshow_gallery: z.array(MediaSchema).optional(),
} as const;

export const BackgroundSettingsSchema = phpRecord(z.looseObject(BackgroundSettingsShape));

export const ShapeDividerSchema = z.looseObject({
  type: z.string(),
  color: z.string().optional(),
  width: SliderSchema.optional(),
  height: SliderSchema.optional(),
  height_tablet: SliderSchema.optional(),
  height_mobile: SliderSchema.optional(),
  flip: ElementorBoolSchema.optional(),
  negative: ElementorBoolSchema.optional(),
  above_content: ElementorBoolSchema.optional(),
});
export type ElementorShapeDivider = z.infer<typeof ShapeDividerSchema>;

export const ResponsiveVisibilityShape = {
  hide_desktop: ElementorBoolSchema.optional(),
  hide_tablet: ElementorBoolSchema.optional(),
  hide_mobile: ElementorBoolSchema.optional(),
} as const;

export const ResponsiveVisibilitySchema = z.looseObject(ResponsiveVisibilityShape);

function isSafeScopedDeclarations(value: string): boolean {
  if (!value.trim()) return true;
  if (value.includes("<") || value.includes("/*") || value.includes("*/")) return false;
  if (hasBlockedCssPattern(value)) return false;
  const syntax = stripAndValidateCssSyntax(value, {
    declarationsOnly: true,
    rejectUnquotedAt: true,
  });
  return syntax.valid;
}

export const ScopedCssRuleSchema = z.object({
  selector: z
    .string()
    .min(1)
    .refine(
      (v) => isSafeCssRuleHeader(v, "selector"),
      "Scoped CSS selector contains disallowed characters",
    ),
  declarations: z
    .string()
    .refine(isSafeScopedDeclarations, "Scoped CSS declarations contain disallowed syntax"),
  media: z
    .string()
    .refine(
      (v) => isSafeCssRuleHeader(v, "media"),
      "Scoped CSS media query contains disallowed characters",
    )
    .optional(),
});
export type ScopedCssRule = z.infer<typeof ScopedCssRuleSchema>;
