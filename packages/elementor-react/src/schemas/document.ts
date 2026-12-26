import { z } from "zod";
import {
  BackgroundSettingsShape,
  DimensionSchema,
  ElementIdSchema,
  ElementorBoolSchema,
  ElementorNumberSchema,
  normalizeAndValidateUrl,
  phpRecord,
  ResponsiveVisibilityShape,
  ScopedCssRuleSchema,
  ShapeDividerSchema,
  SliderSchema,
} from "./primitives";

const OptionalSafeMediaUrlSchema = z
  .string()
  .optional()
  .transform((u) => {
    if (!u) return undefined;
    const clean = normalizeAndValidateUrl(u, { allowMailTelHash: false });
    return clean || undefined;
  });

function emptyToUndefined<T extends z.ZodType>(schema: T) {
  return z.preprocess((val) => (val === "" || val === null ? undefined : val), schema);
}

const StickyOnSchema = z.preprocess((val) => {
  if (val === "" || val === null || val === undefined) return undefined;
  if (!Array.isArray(val)) return undefined;
  const filtered = val.filter(
    (v): v is "desktop" | "tablet" | "mobile" =>
      v === "desktop" || v === "tablet" || v === "mobile",
  );
  return filtered.length > 0 ? filtered : undefined;
}, z.array(z.enum(["desktop", "tablet", "mobile"])).optional());

export const SectionSettingsSchema = phpRecord(
  z.looseObject({
    ...BackgroundSettingsShape,
    ...ResponsiveVisibilityShape,
    layout: emptyToUndefined(z.enum(["boxed", "full_width"]).default("boxed")),
    content_width: SliderSchema.optional(),
    gap: emptyToUndefined(
      z.enum(["default", "no", "narrow", "extended", "wide", "wider"]).default("default"),
    ),
    height: emptyToUndefined(z.enum(["default", "min-height", "full"]).default("default")),
    custom_height: SliderSchema.optional(),
    content_position: z.string().optional(),
    stretch_section: z.string().optional(),
    reverse_order_tablet: ElementorBoolSchema.optional(),
    reverse_order_mobile: ElementorBoolSchema.optional(),
    sticky: z.enum(["", "top", "bottom"]).optional(),
    sticky_on: StickyOnSchema,
    sticky_offset: ElementorNumberSchema,
    sticky_effects_offset: ElementorNumberSchema,
    padding: DimensionSchema.optional(),
    padding_tablet: DimensionSchema.optional(),
    padding_mobile: DimensionSchema.optional(),
    margin: DimensionSchema.optional(),
    margin_tablet: DimensionSchema.optional(),
    margin_mobile: DimensionSchema.optional(),
    z_index: ElementorNumberSchema,
    _element_id: z.string().optional(),
    css_classes: z.string().optional(),
    shape_divider_top: z.string().optional(),
    shape_divider_top_color: z.string().optional(),
    shape_divider_top_width: SliderSchema.optional(),
    shape_divider_top_height: SliderSchema.optional(),
    shape_divider_top_height_tablet: SliderSchema.optional(),
    shape_divider_top_height_mobile: SliderSchema.optional(),
    shape_divider_top_flip: ElementorBoolSchema.optional(),
    shape_divider_top_negative: ElementorBoolSchema.optional(),
    shape_divider_top_above_content: ElementorBoolSchema.optional(),
    shape_divider_bottom: z.string().optional(),
    shape_divider_bottom_color: z.string().optional(),
    shape_divider_bottom_width: SliderSchema.optional(),
    shape_divider_bottom_height: SliderSchema.optional(),
    shape_divider_bottom_height_tablet: SliderSchema.optional(),
    shape_divider_bottom_height_mobile: SliderSchema.optional(),
    shape_divider_bottom_flip: ElementorBoolSchema.optional(),
    shape_divider_bottom_negative: ElementorBoolSchema.optional(),
    shape_divider_bottom_above_content: ElementorBoolSchema.optional(),
    shape_top: ShapeDividerSchema.optional(),
    shape_bottom: ShapeDividerSchema.optional(),
    custom_css: z.string().optional(),
    promote_hero_image: ElementorBoolSchema.optional(),
    __globals__: phpRecord(z.record(z.string(), z.string())).optional(),
  }),
);
export type SectionSettings = z.infer<typeof SectionSettingsSchema>;

export const ColumnSettingsSchema = phpRecord(
  z.looseObject({
    ...BackgroundSettingsShape,
    ...ResponsiveVisibilityShape,
    _column_size: ElementorNumberSchema.default(100),
    _inline_size: ElementorNumberSchema,
    _inline_size_tablet: ElementorNumberSchema,
    _inline_size_mobile: ElementorNumberSchema,
    content_position: z.string().optional(),
    align: z.string().optional(),
    padding: DimensionSchema.optional(),
    padding_tablet: DimensionSchema.optional(),
    padding_mobile: DimensionSchema.optional(),
    margin: DimensionSchema.optional(),
    margin_tablet: DimensionSchema.optional(),
    margin_mobile: DimensionSchema.optional(),
    sticky: z.enum(["", "top", "bottom"]).optional(),
    sticky_on: StickyOnSchema,
    sticky_offset: ElementorNumberSchema,
    sticky_effects_offset: ElementorNumberSchema,
    _element_id: z.string().optional(),
    shape_top: ShapeDividerSchema.optional(),
    shape_bottom: ShapeDividerSchema.optional(),
    promote_hero_image: ElementorBoolSchema.optional(),
    css_classes: z.string().optional(),
    custom_css: z.string().optional(),
    __globals__: phpRecord(z.record(z.string(), z.string())).optional(),
  }),
);
export type ColumnSettings = z.infer<typeof ColumnSettingsSchema>;

export const ContainerSettingsSchema = phpRecord(
  z.looseObject({
    ...BackgroundSettingsShape,
    ...ResponsiveVisibilityShape,
    container_type: emptyToUndefined(z.enum(["flex", "grid"]).default("flex")),
    content_width: emptyToUndefined(z.enum(["boxed", "full"]).default("boxed")),
    boxed_width: SliderSchema.optional(),
    flex_direction: z.string().optional(),
    flex_wrap: z.string().optional(),
    flex_justify_content: z.string().optional(),
    flex_align_items: z.string().optional(),
    flex_gap: SliderSchema.optional(),
    padding: DimensionSchema.optional(),
    padding_tablet: DimensionSchema.optional(),
    padding_mobile: DimensionSchema.optional(),
    margin: DimensionSchema.optional(),
    margin_tablet: DimensionSchema.optional(),
    margin_mobile: DimensionSchema.optional(),
    sticky: z.enum(["", "top", "bottom"]).optional(),
    sticky_on: StickyOnSchema,
    sticky_offset: ElementorNumberSchema,
    sticky_effects_offset: ElementorNumberSchema,
    html_tag: emptyToUndefined(
      z.enum(["div", "header", "footer", "main", "article", "section", "aside", "nav"]).optional(),
    ),
    _element_id: z.string().optional(),
    shape_divider_top: z.string().optional(),
    shape_divider_top_color: z.string().optional(),
    shape_divider_top_width: SliderSchema.optional(),
    shape_divider_top_height: SliderSchema.optional(),
    shape_divider_top_height_tablet: SliderSchema.optional(),
    shape_divider_top_height_mobile: SliderSchema.optional(),
    shape_divider_top_flip: ElementorBoolSchema.optional(),
    shape_divider_top_negative: ElementorBoolSchema.optional(),
    shape_divider_top_above_content: ElementorBoolSchema.optional(),
    shape_divider_bottom: z.string().optional(),
    shape_divider_bottom_color: z.string().optional(),
    shape_divider_bottom_width: SliderSchema.optional(),
    shape_divider_bottom_height: SliderSchema.optional(),
    shape_divider_bottom_height_tablet: SliderSchema.optional(),
    shape_divider_bottom_height_mobile: SliderSchema.optional(),
    shape_divider_bottom_flip: ElementorBoolSchema.optional(),
    shape_divider_bottom_negative: ElementorBoolSchema.optional(),
    shape_divider_bottom_above_content: ElementorBoolSchema.optional(),
    shape_top: ShapeDividerSchema.optional(),
    shape_bottom: ShapeDividerSchema.optional(),
    promote_hero_image: ElementorBoolSchema.optional(),
    css_classes: z.string().optional(),
    custom_css: z.string().optional(),
    __globals__: phpRecord(z.record(z.string(), z.string())).optional(),
  }),
);
export type ContainerSettings = z.infer<typeof ContainerSettingsSchema>;

export const SectionElementSchema = z.object({
  id: ElementIdSchema,
  elType: z.literal("section"),
  isInner: ElementorBoolSchema.optional(),
  settings: SectionSettingsSchema,
  cssClasses: z.array(z.string()).default([]),
  scopedCss: z.array(ScopedCssRuleSchema).default([]),
  get elements(): z.ZodDefault<z.ZodArray<typeof ElementorElementSchema>> {
    return z.array(ElementorElementSchema).default([]);
  },
});

export const ColumnElementSchema = z.object({
  id: ElementIdSchema,
  elType: z.literal("column"),
  settings: ColumnSettingsSchema,
  cssClasses: z.array(z.string()).default([]),
  scopedCss: z.array(ScopedCssRuleSchema).default([]),
  get elements(): z.ZodDefault<z.ZodArray<typeof ElementorElementSchema>> {
    return z.array(ElementorElementSchema).default([]);
  },
});

export const ContainerElementSchema = z.object({
  id: ElementIdSchema,
  elType: z.literal("container"),
  isInner: ElementorBoolSchema.optional(),
  settings: ContainerSettingsSchema,
  cssClasses: z.array(z.string()).default([]),
  scopedCss: z.array(ScopedCssRuleSchema).default([]),
  get elements(): z.ZodDefault<z.ZodArray<typeof ElementorElementSchema>> {
    return z.array(ElementorElementSchema).default([]);
  },
});

export const WidgetElementSchema = z.object({
  id: ElementIdSchema,
  elType: z.literal("widget"),
  widgetType: z.string().min(1),
  skin: z.string().default("default"),
  globalTemplateId: z.number().int().optional(),
  settings: phpRecord(z.record(z.string(), z.unknown())),
  rawHtml: z.string().optional(),
  cssClasses: z.array(z.string()).default([]),
  scopedCss: z.array(ScopedCssRuleSchema).default([]),
  get elements(): z.ZodDefault<z.ZodArray<typeof ElementorElementSchema>> {
    return z.array(ElementorElementSchema).default([]);
  },
});

export const ElementorElementSchema = z.discriminatedUnion("elType", [
  SectionElementSchema,
  ColumnElementSchema,
  ContainerElementSchema,
  WidgetElementSchema,
]);

export type ElementorSectionElement = z.infer<typeof SectionElementSchema>;
export type ElementorColumnElement = z.infer<typeof ColumnElementSchema>;
export type ElementorContainerElement = z.infer<typeof ContainerElementSchema>;
export type ElementorWidgetElement = z.infer<typeof WidgetElementSchema>;
export type ElementorElement = z.infer<typeof ElementorElementSchema>;

export const ElementorPageSettingsSchema = phpRecord(
  z.looseObject({
    template: z
      .union([z.enum(["elementor_canvas", "elementor_header_footer", "default"]), z.string()])
      .default("default"),
    hide_title: ElementorBoolSchema.optional(),
    background_color: z.string().optional(),
    padding: DimensionSchema.optional(),
    custom_css: z.string().optional(),
  }),
);
export type ElementorPageSettings = z.infer<typeof ElementorPageSettingsSchema>;

export const ElementorSeoSchema = phpRecord(
  z.looseObject({
    title: z.string().default(""),
    description: z.string().default(""),
    canonical: OptionalSafeMediaUrlSchema,
    robots: z.string().optional(),
    ogTitle: z.string().optional(),
    ogDescription: z.string().optional(),
    ogImage: OptionalSafeMediaUrlSchema,
    twitterCard: z.string().optional(),
    lastmod: z.string().optional(),
    jsonLd: z.array(z.record(z.string(), z.unknown())).optional(),
    sourcePlugin: z.enum(["rank-math", "yoast", "live-dom", "none"]).default("none"),
  }),
);
export type ElementorSeo = z.infer<typeof ElementorSeoSchema>;

export const ElementorDocTypeSchema = z.enum([
  "wp-page",
  "wp-post",
  "header",
  "footer",
  "single-page",
  "single-post",
  "landing-page",
  "popup",
  "archive",
]);

export const ElementorDocumentSchema = z.object({
  documentId: z.string().min(1),
  postId: z.number().int(),
  slug: z.string(),
  title: z.string(),
  docType: ElementorDocTypeSchema,
  kitId: z.number().int().default(1),
  sourceMode: z.enum(["wp-db", "live-dom"]),
  pageSettings: ElementorPageSettingsSchema,
  seo: ElementorSeoSchema,
  elements: z.array(ElementorElementSchema).default([]),
  scopedCss: z.array(ScopedCssRuleSchema).default([]),
  customCss: z.string().optional(),
});
export type ElementorDocument = z.infer<typeof ElementorDocumentSchema>;
