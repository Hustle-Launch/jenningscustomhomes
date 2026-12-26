import { z } from "zod";
import {
  DimensionSchema,
  ElementorBoolSchema,
  ElementorNumberSchema,
  IconValueSchema,
  LinkSchema,
  MediaSchema,
  normalizeAndValidateUrl,
  phpRecord,
  SafeNavUrlSchema,
  SliderSchema,
} from "./primitives";

function emptyToUndefined<T extends z.ZodType>(schema: T) {
  return z.preprocess((val) => (val === "" || val === null ? undefined : val), schema);
}

const OptionalSafeNavUrlSchema = z
  .string()
  .optional()
  .transform((u) => {
    if (!u) return undefined;
    const clean = normalizeAndValidateUrl(u, { allowMailTelHash: true });
    return clean || undefined;
  });

const OptionalSafeHttpUrlSchema = z
  .string()
  .optional()
  .transform((u) => {
    if (!u) return undefined;
    const clean = normalizeAndValidateUrl(u, { allowMailTelHash: false });
    return clean || undefined;
  });

/**
 * Shared settings accepted by every Elementor widget.
 */
export const BaseWidgetSettingsSchema = z.looseObject({
  _element_id: z.string().optional(),
  _css_classes: z.string().optional(),
  _margin: DimensionSchema.optional(),
  _margin_tablet: DimensionSchema.optional(),
  _margin_mobile: DimensionSchema.optional(),
  _padding: DimensionSchema.optional(),
  _padding_tablet: DimensionSchema.optional(),
  _padding_mobile: DimensionSchema.optional(),
  _z_index: ElementorNumberSchema,
  _skin: z.string().optional(),
  hide_desktop: ElementorBoolSchema.optional(),
  hide_tablet: ElementorBoolSchema.optional(),
  hide_mobile: ElementorBoolSchema.optional(),
  custom_css: z.string().optional(),
  __globals__: phpRecord(z.record(z.string(), z.string())).optional(),
  __dynamic__: phpRecord(z.record(z.string(), z.string())).optional(),
});

const HeadingTagSchema = z.enum(["h1", "h2", "h3", "h4", "h5", "h6", "div", "span", "p"]);

export const WidgetSchemas = {
  // --- 29 Core / Pro / WP Elementor Widgets ---
  heading: BaseWidgetSettingsSchema.extend({
    title: z.string().default(""),
    header_size: HeadingTagSchema.default("h2"),
    align: z.string().optional(),
    align_tablet: z.string().optional(),
    align_mobile: z.string().optional(),
    title_color: z.string().optional(),
    link: LinkSchema.optional(),
  }),
  "text-editor": BaseWidgetSettingsSchema.extend({
    editor: z.string().default(""),
    align: z.string().optional(),
    text_color: z.string().optional(),
  }),
  image: BaseWidgetSettingsSchema.extend({
    image: MediaSchema.default({ url: "" }),
    caption: z.string().optional(),
    align: z.string().optional(),
    link_to: z.string().optional(),
    link: LinkSchema.optional(),
    hover_animation: z.string().optional(),
  }),
  button: BaseWidgetSettingsSchema.extend({
    text: z.string().default(""),
    link: LinkSchema.default({ url: "" }),
    align: z.string().optional(),
    size: z.string().optional(),
    selected_icon: IconValueSchema.optional(),
    icon_align: z.enum(["left", "right"]).optional(),
    button_css_id: z.string().optional(),
    hover_animation: z.string().optional(),
  }),
  "animated-headline": BaseWidgetSettingsSchema.extend({
    before_text: z.string().default(""),
    highlighted_text: z.string().optional(),
    rotating_text: z.string().optional(),
    after_text: z.string().optional(),
    tag: HeadingTagSchema.default("h2"),
    headline_style: z.string().optional(),
    align: z.string().optional(),
  }),
  "theme-site-logo": BaseWidgetSettingsSchema.extend({
    image: MediaSchema.default({ url: "" }),
    link: LinkSchema.default({ url: "/" }),
    align: z.string().optional(),
  }),
  "search-form": BaseWidgetSettingsSchema.extend({
    skin: z.string().default("classic"),
    placeholder: z.string().default("Search..."),
    action: OptionalSafeNavUrlSchema,
  }),
  video: BaseWidgetSettingsSchema.extend({
    video_type: z.enum(["hosted", "youtube", "vimeo", "dailymotion"]).default("hosted"),
    hosted_url: MediaSchema.optional(),
    youtube_url: OptionalSafeHttpUrlSchema,
    vimeo_url: OptionalSafeHttpUrlSchema,
    poster: MediaSchema.optional(),
    aspect_ratio: z.string().default("169"),
    autoplay: ElementorBoolSchema.optional(),
    mute: ElementorBoolSchema.optional(),
    loop: ElementorBoolSchema.optional(),
    controls: ElementorBoolSchema.default(true),
    playsinline: ElementorBoolSchema.default(true),
    play_on_mobile: ElementorBoolSchema.optional(),
  }),
  "star-rating": BaseWidgetSettingsSchema.extend({
    rating_scale: ElementorNumberSchema.default(5),
    rating: ElementorNumberSchema.default(5),
    title: z.string().optional(),
    align: z.string().optional(),
  }),
  "social-icons": BaseWidgetSettingsSchema.extend({
    social_icon_list: z
      .array(
        z.looseObject({
          _id: z.string().optional(),
          social_icon: IconValueSchema.optional(),
          name: z.string().optional(),
          link: LinkSchema.default({ url: "" }),
        }),
      )
      .default([]),
    shape: z.enum(["rounded", "square", "circle"]).default("circle"),
    align: z.string().optional(),
  }),
  "nav-menu": BaseWidgetSettingsSchema.extend({
    menu: z.string().optional(),
    layout: z.enum(["horizontal", "vertical", "dropdown"]).default("horizontal"),
    align_items: z.string().optional(),
    items: z
      .array(
        z.looseObject({
          label: z.string(),
          url: SafeNavUrlSchema,
          isActive: z.boolean().optional(),
        }),
      )
      .default([]),
  }),
  "icon-list": BaseWidgetSettingsSchema.extend({
    view: z.enum(["traditional", "inline"]).default("traditional"),
    icon_list: z
      .array(
        z.looseObject({
          _id: z.string().optional(),
          text: z.string().default(""),
          selected_icon: IconValueSchema.optional(),
          icon_name: z.string().optional(),
          link: LinkSchema.optional(),
        }),
      )
      .default([]),
  }),
  spacer: BaseWidgetSettingsSchema.extend({
    space: SliderSchema.default({ unit: "px", size: 50 }),
    space_tablet: SliderSchema.optional(),
    space_mobile: SliderSchema.optional(),
  }),
  sitemap: BaseWidgetSettingsSchema.extend({
    sitemap_items: z
      .array(
        z.looseObject({
          title: z.string().optional(),
          links: z
            .array(
              z.looseObject({
                label: z.string(),
                url: SafeNavUrlSchema,
              }),
            )
            .default([]),
        }),
      )
      .default([]),
  }),
  "icon-box": BaseWidgetSettingsSchema.extend({
    selected_icon: IconValueSchema.optional(),
    icon_name: z.string().optional(),
    title_text: z.string().default(""),
    description_text: z.string().default(""),
    title_size: HeadingTagSchema.default("h3"),
    position: z.enum(["top", "left", "right"]).default("top"),
    link: LinkSchema.optional(),
  }),
  "theme-post-title": BaseWidgetSettingsSchema.extend({
    title: z.string().optional(),
    header_size: HeadingTagSchema.default("h1"),
    align: z.string().optional(),
  }),
  "theme-post-content": BaseWidgetSettingsSchema.extend({}),
  "theme-post-excerpt": BaseWidgetSettingsSchema.extend({
    excerpt: z.string().optional(),
  }),
  icon: BaseWidgetSettingsSchema.extend({
    selected_icon: IconValueSchema.optional(),
    icon_name: z.string().optional(),
    view: z.enum(["default", "stacked", "framed"]).default("default"),
    shape: z.enum(["circle", "square"]).default("circle"),
    link: LinkSchema.optional(),
    align: z.string().optional(),
  }),
  gallery: BaseWidgetSettingsSchema.extend({
    gallery_type: emptyToUndefined(z.enum(["single", "multiple"]).default("single")),
    gallery_layout: emptyToUndefined(z.enum(["grid", "justified", "masonry"]).optional()),
    show_all_galleries: ElementorBoolSchema.optional(),
    all_galleries_label: z.string().default("All"),
    gallery_categories: z
      .array(
        z.looseObject({
          id: z.string(),
          title: z.string(),
        }),
      )
      .default([]),
    gallery: z
      .array(
        MediaSchema.and(
          z.looseObject({
            tags: z.array(z.string()).optional(),
          }),
        ),
      )
      .default([]),
    columns: ElementorNumberSchema.default(4),
    columns_tablet: ElementorNumberSchema,
    columns_mobile: ElementorNumberSchema,
    aspect_ratio: z.string().optional(),
    gap: SliderSchema.optional(),
  }),
  "post-info": BaseWidgetSettingsSchema.extend({
    icon_list: z
      .array(
        z.looseObject({
          type: z.string().optional(),
          text: z.string().default(""),
          url: OptionalSafeNavUrlSchema,
        }),
      )
      .default([]),
  }),
  "wp-widget-archives": BaseWidgetSettingsSchema.extend({
    title: z.string().default("Archives"),
    items: z.array(z.looseObject({ label: z.string(), url: SafeNavUrlSchema })).default([]),
  }),
  "theme-post-featured-image": BaseWidgetSettingsSchema.extend({
    image: MediaSchema.optional(),
  }),
  "table-of-contents": BaseWidgetSettingsSchema.extend({
    title: z.string().default("Table of Contents"),
    headings: z
      .array(z.looseObject({ id: z.string(), text: z.string(), level: z.number().default(2) }))
      .default([]),
  }),
  "post-navigation": BaseWidgetSettingsSchema.extend({
    prev: z.looseObject({ label: z.string(), title: z.string(), url: SafeNavUrlSchema }).optional(),
    next: z.looseObject({ label: z.string(), title: z.string(), url: SafeNavUrlSchema }).optional(),
  }),
  "post-comments": BaseWidgetSettingsSchema.extend({
    closedMessage: z.string().optional(),
  }),
  html: BaseWidgetSettingsSchema.extend({
    html: z.string().default(""),
  }),
  form: BaseWidgetSettingsSchema.extend({
    form_name: z.string().default("Form"),
    form_id: z.string().optional(),
    button_text: z.string().default("Send"),
    selected_button_icon: IconValueSchema.optional(),
    redirect_to: OptionalSafeNavUrlSchema,
    form_fields: z
      .array(
        z.looseObject({
          _id: z.string().optional(),
          custom_id: z.string().optional(),
          field_type: z
            .enum([
              "text",
              "email",
              "tel",
              "textarea",
              "select",
              "checkbox",
              "radio",
              "hidden",
              "number",
              "url",
            ])
            .default("text"),
          field_label: z.string().default(""),
          placeholder: z.string().optional(),
          required: ElementorBoolSchema.optional(),
          field_options: z.union([z.string(), z.array(z.string())]).optional(),
          width: z.string().optional(),
        }),
      )
      .default([]),
  }),
  "author-box": BaseWidgetSettingsSchema.extend({
    author_name: z.string().default(""),
    author_bio: z.string().default(""),
    author_avatar: MediaSchema.optional(),
    link: LinkSchema.optional(),
  }),

  // --- 10 Standard Reusable Elementor Widgets ---
  divider: BaseWidgetSettingsSchema.extend({
    style: z.string().default("solid"),
    weight: SliderSchema.optional(),
    color: z.string().optional(),
    width: SliderSchema.optional(),
    align: z.string().optional(),
  }),
  "image-box": BaseWidgetSettingsSchema.extend({
    image: MediaSchema.default({ url: "" }),
    title_text: z.string().default(""),
    description_text: z.string().default(""),
    title_size: HeadingTagSchema.default("h3"),
    position: z.enum(["top", "left", "right"]).default("top"),
    link: LinkSchema.optional(),
  }),
  testimonial: BaseWidgetSettingsSchema.extend({
    testimonial_content: z.string().default(""),
    testimonial_name: z.string().default(""),
    testimonial_job: z.string().optional(),
    testimonial_image: MediaSchema.optional(),
  }),
  counter: BaseWidgetSettingsSchema.extend({
    starting_number: ElementorNumberSchema.default(0),
    ending_number: ElementorNumberSchema.default(100),
    prefix: z.string().optional(),
    suffix: z.string().optional(),
    title: z.string().default(""),
  }),
  accordion: BaseWidgetSettingsSchema.extend({
    tabs: z
      .array(
        z.looseObject({
          _id: z.string().optional(),
          tab_title: z.string().default(""),
          tab_content: z.string().default(""),
        }),
      )
      .default([]),
  }),
  tabs: BaseWidgetSettingsSchema.extend({
    tabs: z
      .array(
        z.looseObject({
          _id: z.string().optional(),
          tab_title: z.string().default(""),
          tab_content: z.string().default(""),
        }),
      )
      .default([]),
  }),
  google_maps: BaseWidgetSettingsSchema.extend({
    address: z.string().default(""),
    embed_url: OptionalSafeHttpUrlSchema,
    zoom: SliderSchema.optional(),
    height: SliderSchema.optional(),
  }),
  "nested-carousel": BaseWidgetSettingsSchema.extend({
    slides_to_show: ElementorNumberSchema.default(1),
    slides_to_show_tablet: ElementorNumberSchema,
    slides_to_show_mobile: ElementorNumberSchema,
    slides_to_scroll: ElementorNumberSchema.default(1),
    autoplay: ElementorBoolSchema.optional(),
    autoplay_speed: ElementorNumberSchema.default(5000),
    pause_on_hover: ElementorBoolSchema.optional(),
    infinite: ElementorBoolSchema.optional(),
    navigation: emptyToUndefined(z.enum(["both", "arrows", "dots", "none"]).default("none")),
    image_spacing_custom: SliderSchema.optional(),
  }),
  blockquote: BaseWidgetSettingsSchema.extend({
    blockquote_content: z.string().default(""),
    author_name: z.string().optional(),
    blockquote_skin: emptyToUndefined(
      z.enum(["border", "quotation", "boxed", "clean"]).default("border"),
    ),
    alignment: z.string().optional(),
  }),
  template: BaseWidgetSettingsSchema.extend({
    template_id: ElementorNumberSchema,
    template_type: z.string().optional(),
  }),
} as const;

export type KnownWidgetType = keyof typeof WidgetSchemas;

export type WidgetSettingsMap = {
  [K in KnownWidgetType]: z.infer<(typeof WidgetSchemas)[K]>;
};

export const KNOWN_WIDGET_TYPES = Object.keys(WidgetSchemas) as KnownWidgetType[];

export function isKnownWidgetType(widgetType: string): widgetType is KnownWidgetType {
  return Object.hasOwn(WidgetSchemas, widgetType);
}

/**
 * Normalize Elementor widgetType + skin consistently across Mode A (WP DB) and Mode B (Live DOM).
 * Example: `"heading.default"` -> `{ widgetType: "heading", skin: "default" }`.
 */
export function normalizeWidgetTypeAndSkin(
  rawWidgetType: string,
  explicitSkin?: string,
): { widgetType: string; skin: string } {
  const trimmed = rawWidgetType.trim();
  const dotIdx = trimmed.indexOf(".");
  if (dotIdx > 0) {
    return {
      widgetType: trimmed.slice(0, dotIdx),
      skin: explicitSkin?.trim() || trimmed.slice(dotIdx + 1) || "default",
    };
  }
  return {
    widgetType: trimmed,
    skin: explicitSkin?.trim() || "default",
  };
}
