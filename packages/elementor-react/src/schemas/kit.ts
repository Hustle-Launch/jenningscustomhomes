import { z } from "zod";
import { isSafeCssTokenValue } from "./css-security";
import { CssUnitSchema, ElementorNumberSchema, phpRecord, SliderSchema } from "./primitives";

export const KitColorItemSchema = z.looseObject({
  _id: z.string(),
  title: z.string().default(""),
  color: z.string(),
});
export type KitColorItem = z.infer<typeof KitColorItemSchema>;

export const KitTypographyItemSchema = z.looseObject({
  _id: z.string(),
  title: z.string().default(""),
  typography_font_family: z.string().optional(),
  typography_font_weight: z.union([z.string(), z.number()]).optional(),
  typography_font_size: SliderSchema.optional(),
  typography_line_height: SliderSchema.optional(),
  typography_letter_spacing: SliderSchema.optional(),
  typography_text_transform: z.string().optional(),
});
export type KitTypographyItem = z.infer<typeof KitTypographyItemSchema>;

/**
 * Coerce PHP sequential or non-sequential integer-keyed objects (`{ "1": {...} }`) into arrays.
 */
function phpArray<T extends z.ZodType>(itemSchema: T) {
  return z.preprocess((val) => {
    if (Array.isArray(val)) return val;
    if (val && typeof val === "object") {
      return Object.values(val as Record<string, unknown>);
    }
    return [];
  }, z.array(itemSchema).default([]));
}

const CssScalarSchema = z.preprocess((val) => {
  if (val === null || val === undefined) return undefined;
  if (Array.isArray(val)) return undefined;
  if (typeof val === "object") {
    const obj = val as Record<string, unknown>;
    if ("size" in obj) {
      if (obj.size !== undefined && obj.size !== null && obj.size !== "") {
        const unitParsed = CssUnitSchema.safeParse(obj.unit);
        const unit = unitParsed.success ? unitParsed.data : "px";
        return `${obj.size}${unit}`;
      }
      return undefined;
    }
    // Real Elementor Kit DIMENSIONS objects (e.g. button_border_radius, form_field_border_radius)
    if ("top" in obj || "right" in obj || "bottom" in obj || "left" in obj) {
      const sides = [obj.top, obj.right, obj.bottom, obj.left];
      const hasAny = sides.some((s) => s !== undefined && s !== null && s !== "");
      if (!hasAny) return undefined;
      const unitParsed = CssUnitSchema.safeParse(obj.unit);
      const unit = unitParsed.success ? unitParsed.data : "px";
      const fmt = (s: unknown) => {
        if (s === undefined || s === null || s === "") return "0";
        const str = String(s).trim();
        if (!str || str === "0") return "0";
        return /^-?\d+(\.\d+)?$/.test(str) ? `${str}${unit}` : str;
      };
      const formatted = sides.map(fmt);
      if (formatted.every((f) => f === formatted[0])) {
        return formatted[0];
      }
      return formatted.join(" ");
    }
    return undefined;
  }
  return typeof val === "number" ? `${val}px` : val;
}, z.string().optional());

export const ElementorKitSchema = phpRecord(
  z.looseObject({
    kitId: z.number().int().default(1),
    system_colors: phpArray(KitColorItemSchema),
    custom_colors: phpArray(KitColorItemSchema),
    system_typography: phpArray(KitTypographyItemSchema),
    custom_typography: phpArray(KitTypographyItemSchema),
    container_width: SliderSchema.default({ unit: "px", size: 1140 }),
    container_width_tablet: SliderSchema.default({ unit: "px", size: 1024 }),
    container_width_mobile: SliderSchema.default({ unit: "px", size: 767 }),
    viewport_tablet: ElementorNumberSchema.default(1024),
    viewport_mobile: ElementorNumberSchema.default(767),
    space_between_widgets: SliderSchema.default({ unit: "px", size: 20 }),
    body_color: z.string().default("#444444"),
    body_background_color: z.string().optional(),
    body_font_size: CssScalarSchema.transform((v) => v || "18px"),
    body_line_height: CssScalarSchema.optional(),
    body_font_family: z
      .string()
      .default(
        '"Helvetica Neue", Helvetica, Arial, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      ),
    heading_font_family: z.string().optional(),
    heading_color: z.string().optional(),
    paragraph_spacing: CssScalarSchema.transform((v) => v || "1.3em"),
    link_color: z.string().default("var(--e-global-color-accent)"),
    link_font_family: z.string().optional(),
    link_decoration: z.string().default("underline"),
    button_background_color: z.string().default("var(--e-global-color-accent)"),
    button_hover_background_color: z.string().default("var(--e-global-color-accent)"),
    button_text_color: z.string().default("#171717"),
    button_border_radius: CssScalarSchema.transform((v) => v || "0px"),
    button_padding: CssScalarSchema.optional(),
    form_field_border_radius: CssScalarSchema.transform((v) => v || "0px"),
    container_default_padding: phpRecord(
      z.object({
        top: z.string().optional(),
        right: z.string().optional(),
        bottom: z.string().optional(),
        left: z.string().optional(),
      }),
    ).optional(),
    heading_sizes: phpRecord(
      z.object({
        h1: z.string().default("2em"),
        h2: z.string().default("1.8em"),
        h3: z.string().default("1.6em"),
        h4: z.string().default("1.4em"),
        h5: z.string().default("1.3em"),
        h6: z.string().default("1.2em"),
      }),
    ).default({
      h1: "2em",
      h2: "1.8em",
      h3: "1.6em",
      h4: "1.4em",
      h5: "1.3em",
      h6: "1.2em",
    }),
    custom_css: z.string().optional(),
  }),
);
export type ElementorKit = z.infer<typeof ElementorKitSchema>;

/**
 * Resolve Elementor `__globals__` references (e.g., `"globals/colors?id=accent"` or `"globals/typography?id=primary"`)
 * against the active Kit into CSS custom properties with safe literal fallbacks.
 */
export function resolveGlobalToken(ref: string | undefined, kit: ElementorKit): string | undefined {
  if (!ref) return undefined;
  const colorMatch = ref.match(/^globals\/colors\?id=([a-zA-Z0-9_-]+)$/);
  if (colorMatch?.[1]) {
    const id = colorMatch[1];
    const allColors = [...kit.system_colors, ...kit.custom_colors];
    const found = allColors.find((c) => c._id === id);
    const trimmedColor = found?.color?.trim() ?? "";
    // Disallow `)` / quotes / parens inside var() fallback so value cannot break out of var(...)
    return trimmedColor &&
      isSafeCssTokenValue(trimmedColor, { allowParens: false, allowQuotes: false })
      ? `var(--e-global-color-${id}, ${trimmedColor})`
      : `var(--e-global-color-${id})`;
  }
  const typoMatch = ref.match(/^globals\/typography\?id=([a-zA-Z0-9_-]+)$/);
  if (typoMatch?.[1]) {
    const id = typoMatch[1];
    const allTypos = [...kit.system_typography, ...kit.custom_typography];
    const found = allTypos.find((t) => t._id === id);
    const fam = found?.typography_font_family?.trim() ?? "";
    return fam && isSafeCssTokenValue(fam, { allowParens: false, allowQuotes: true })
      ? `var(--e-global-typography-${id}-font-family, ${fam})`
      : `var(--e-global-typography-${id}-font-family)`;
  }
  return undefined;
}
