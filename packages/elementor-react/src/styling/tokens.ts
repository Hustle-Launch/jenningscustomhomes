import { sanitizeElementorCss } from "../registry/sanitize";
import { isSafeCssTokenValue } from "../schemas/css-security";
import type { ElementorKit } from "../schemas/kit";

function sanitizeCssValue(
  raw: string | number | undefined,
  options?: { allowParens?: boolean; allowQuotes?: boolean },
): string {
  if (raw === undefined || raw === null) return "";
  const str = String(raw).trim();
  if (!str) return "";
  if (
    !isSafeCssTokenValue(str, {
      allowParens: options?.allowParens ?? true,
      allowQuotes: options?.allowQuotes ?? true,
    })
  ) {
    return "";
  }
  return str;
}

/**
 * Generate `:root` CSS custom properties for an Elementor Kit (`--e-global-color-*`,
 * `--e-global-typography-*`, `--e-kit-*`, container widths, widget spacing).
 */
export function buildKitRootVariablesCss(
  kit: ElementorKit,
  options?: { resolveMediaUrl?: (url: string) => string },
): string {
  const vars: string[] = [];

  const pushVar = (name: string, val: string | number | undefined) => {
    const clean = sanitizeCssValue(val);
    if (clean) vars.push(`${name}: ${clean};`);
  };

  for (const item of [...kit.system_colors, ...kit.custom_colors]) {
    const safeId = item._id.replace(/[^a-zA-Z0-9_-]/g, "");
    if (!safeId) continue;
    pushVar(`--e-global-color-${safeId}`, item.color);
  }

  for (const typo of [...kit.system_typography, ...kit.custom_typography]) {
    const safeId = typo._id.replace(/[^a-zA-Z0-9_-]/g, "");
    if (!safeId) continue;
    if (typo.typography_font_family) {
      const famLower = typo.typography_font_family.toLowerCase();
      const fam =
        famLower === "helvetica"
          ? '"Helvetica Neue", Helvetica, Arial, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
          : famLower === "georgia"
            ? 'Georgia, "Times New Roman", Times, serif'
            : typo.typography_font_family;
      pushVar(`--e-global-typography-${safeId}-font-family`, fam);
    }
    if (typo.typography_font_weight !== undefined) {
      pushVar(`--e-global-typography-${safeId}-font-weight`, typo.typography_font_weight);
    }
    if (typo.typography_font_size?.size !== undefined) {
      pushVar(
        `--e-global-typography-${safeId}-font-size`,
        `${typo.typography_font_size.size}${typo.typography_font_size.unit}`,
      );
    }
    if (typo.typography_line_height?.size !== undefined) {
      pushVar(
        `--e-global-typography-${safeId}-line-height`,
        `${typo.typography_line_height.size}${typo.typography_line_height.unit}`,
      );
    }
  }

  const containerDesktop = kit.container_width.size ?? 1140;
  const containerTablet = kit.container_width_tablet.size ?? 1024;
  const containerMobile = kit.container_width_mobile.size ?? 767;
  const widgetSpace = kit.space_between_widgets.size ?? 20;

  pushVar("--e-container-max-width", `${containerDesktop}${kit.container_width.unit}`);
  pushVar("--container-max-width", `${containerDesktop}${kit.container_width.unit}`);
  pushVar("--e-container-max-width-tablet", `${containerTablet}${kit.container_width_tablet.unit}`);
  pushVar("--e-container-max-width-mobile", `${containerMobile}${kit.container_width_mobile.unit}`);
  pushVar("--e-widgets-spacing", `${widgetSpace}${kit.space_between_widgets.unit}`);
  pushVar("--widgets-spacing-row", `${widgetSpace}${kit.space_between_widgets.unit}`);
  pushVar("--widgets-spacing-column", `${widgetSpace}${kit.space_between_widgets.unit}`);
  pushVar("--e-kit-font-size", kit.body_font_size);
  pushVar("--e-kit-line-height", kit.body_line_height);
  pushVar("--e-kit-bg", kit.body_background_color);
  pushVar("--e-kit-font-family", kit.body_font_family);
  pushVar("--e-kit-heading-font-family", kit.heading_font_family);
  pushVar("--e-kit-heading-color", kit.heading_color);
  pushVar("--e-kit-link-color", kit.link_color);
  pushVar("--e-kit-link-font-family", kit.link_font_family);
  pushVar("--e-kit-paragraph-spacing", kit.paragraph_spacing);
  pushVar("--e-kit-btn-bg", kit.button_background_color);
  pushVar("--e-kit-btn-bg-hover", kit.button_hover_background_color);
  pushVar("--e-kit-btn-color", kit.button_text_color);
  pushVar("--e-kit-btn-radius", kit.button_border_radius);
  pushVar("--e-kit-btn-padding", kit.button_padding);
  if (kit.container_default_padding) {
    pushVar("--container-default-padding-top", kit.container_default_padding.top);
    pushVar("--container-default-padding-right", kit.container_default_padding.right);
    pushVar("--container-default-padding-bottom", kit.container_default_padding.bottom);
    pushVar("--container-default-padding-left", kit.container_default_padding.left);
  }
  pushVar("--e-kit-h1-size", kit.heading_sizes.h1);
  pushVar("--e-kit-h2-size", kit.heading_sizes.h2);
  pushVar("--e-kit-h3-size", kit.heading_sizes.h3);
  pushVar("--e-kit-h4-size", kit.heading_sizes.h4);
  pushVar("--e-kit-h5-size", kit.heading_sizes.h5);
  pushVar("--e-kit-h6-size", kit.heading_sizes.h6);

  const blocks: string[] = [
    "@layer properties, theme, base, components, utilities, elementor-overrides;",
    `@layer theme { :root { ${vars.join(" ")} } }`,
  ];

  if (kit.custom_css) {
    const safeCustom = sanitizeElementorCss(kit.custom_css, {
      resolveMediaUrl: options?.resolveMediaUrl,
    });
    if (safeCustom) {
      blocks.push(`@layer elementor-overrides { ${safeCustom} }`);
    }
  }

  return blocks.join("\n");
}

/**
 * Generate a Tailwind v4 `@theme inline` snippet bridging Kit colors cleanly
 * under `--color-e-*` so they never collide with shadcn/ui `--primary`/`--accent` tokens.
 */
export function buildTailwindThemeBridgeSnippet(kit: ElementorKit): string {
  const lines: string[] = ["@theme inline {"];
  for (const item of [...kit.system_colors, ...kit.custom_colors]) {
    const safeId = item._id.replace(/[^a-zA-Z0-9_-]/g, "");
    const safeColor = sanitizeCssValue(item.color, { allowParens: false, allowQuotes: false });
    if (!safeId || !safeColor) continue;
    lines.push(`  --color-e-${safeId}: var(--e-global-color-${safeId}, ${safeColor});`);
  }
  const safeRadius = sanitizeCssValue(kit.button_border_radius) || "0px";
  lines.push(`  --radius-button: ${safeRadius};`);
  lines.push("}");
  return lines.join("\n");
}
