import type { ResolvedMedia } from "@hustle-launch/elementor-react";
import mediaDimsRaw from "../content/media-dims.json";

interface DimEntry {
  file: string;
  w: number;
  h: number;
}

interface MediaStemRecord {
  full?: DimEntry;
  w800?: DimEntry;
  w480?: DimEntry;
}

const mediaDims = mediaDimsRaw as Record<string, MediaStemRecord>;

const WP_ALIAS_MAP: Record<string, string> = {
  "jch-logo": "jch-logo",
  "monarch-mountain-foundations-logo-square": "monarch-mountain-foundations-logo-square",
  "cropped-jch-icon-light-270x270": "favicon",
  "cropped-jch-icon-light": "favicon",
};

const DEFAULT_ALT_BY_STEM: Record<string, string> = {
  "jch-logo": "Jennings Custom Homes",
  "monarch-mountain-foundations-logo-square": "Monarch Mountain Foundations",
  "angi-super-service-award": "Angi Super Service Award",
  "bbb-a-plus-square-blue": "Better Business Bureau A+ Accredited Business",
  chamber: "Highlands-Cashiers Chamber of Commerce",
  "smhba-logo": "Smoky Mountain Home Builders Association",
  "nhba-logo": "National Association of Home Builders",
  favicon: "Jennings Custom Homes",
};

const DEFAULT_SIZES_BY_STEM: Record<string, string> = {
  "jch-logo": "(max-width: 767px) 160px, 220px",
  "angi-super-service-award": "140px",
  "bbb-a-plus-square-blue": "140px",
  chamber: "180px",
  "smhba-logo": "180px",
  "nhba-logo": "140px",
  "monarch-mountain-foundations-logo-square": "140px",
};

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function normalizeJenningsFilenameToStem(url: string): string {
  const clean = url.split(/[?#]/)[0] ?? "";
  const base = clean.split("/").pop() ?? "";
  const decoded = safeDecodeURIComponent(base);
  const noExt = decoded.replace(/\.webp$/i, "").replace(/\.[a-z0-9]{2,5}$/i, "");
  const stripped = noExt
    .replace(/-(?:480|800|1400)w$/i, "")
    .replace(/-\d+x\d+$/i, "")
    .replace(/-scaled$/i, "")
    .toLowerCase();
  return WP_ALIAS_MAP[stripped] ?? stripped;
}

function buildResponsiveImage(stemKey: string, fallbackAlt = ""): ResolvedMedia | undefined {
  const record = mediaDims[stemKey];
  const defaultAlt = fallbackAlt || DEFAULT_ALT_BY_STEM[stemKey] || "";
  const sizes =
    DEFAULT_SIZES_BY_STEM[stemKey] ?? "(max-width: 767px) 100vw, (max-width: 1024px) 50vw, 600px";

  if (record) {
    const full = record.full ?? record.w800 ?? record.w480;
    if (full) {
      const srcSetParts: string[] = [];
      const seenWidths = new Set<number>();
      for (const tier of [record.w480, record.w800, record.full]) {
        if (tier && !seenWidths.has(tier.w)) {
          seenWidths.add(tier.w);
          srcSetParts.push(`${encodeURI(tier.file)} ${tier.w}w`);
        }
      }
      return {
        src: encodeURI(full.file),
        srcSet: srcSetParts.length > 1 ? srcSetParts.join(", ") : undefined,
        sizes,
        width: full.w,
        height: full.h,
        alt: defaultAlt,
      };
    }
  }

  return undefined;
}

/**
 * Resolve any WordPress upload URL or local asset path to an optimized local WebP/SVG
 * with responsive `srcSet` and exact integer dimensions.
 * Guarantees zero runtime hotlinking to `wp-content/uploads/`.
 */
export function resolveJenningsMedia(rawUrl: string): ResolvedMedia {
  if (!rawUrl) return { src: "" };
  const trimmed = rawUrl.trim();
  const stem = normalizeJenningsFilenameToStem(trimmed);

  const img = buildResponsiveImage(stem);
  if (img) return img;

  if (trimmed.startsWith("/images/") || trimmed.startsWith("/videos/")) {
    let decoded = trimmed;
    try {
      decoded = decodeURI(trimmed);
    } catch {
      decoded = trimmed;
    }
    return { src: encodeURI(decoded) };
  }

  if (/wp-content\/uploads|gravatar\.com/i.test(trimmed)) {
    return (
      buildResponsiveImage("jch-logo") ?? {
        src: "/images/JCH-Logo.svg",
      }
    );
  }

  return { src: trimmed };
}

export function resolveJenningsMediaUrl(rawUrl: string): string {
  return resolveJenningsMedia(rawUrl).src;
}

/**
 * Normalize internal Jennings Custom Homes URLs into canonical trailing-slash local routes.
 * Preserves `#elementor-action:action=popup:open...` links so the Renderer's `onPopupOpen`
 * opens the mobile navigation drawer cleanly.
 */
export function resolveJenningsHref(rawUrl: string): string {
  if (!rawUrl) return "";
  const url = rawUrl.trim().replace(/^(?:https?:\/\/)+(https?:\/\/)/i, "$1");

  // Preserve Elementor Pro popup action triggers so onPopupOpen opens the mobile slide-out menu
  if (/^#elementor-action(?:%3A|:)action(?:%3D|=)popup/i.test(url)) {
    return url;
  }

  // Remap legacy Elementor footer form field anchor (`#form-field-name`) to the footer contact section
  if (url === "#form-field-name") {
    return "#footer-contact";
  }

  // Rewrite any wp-content/uploads link (e.g. gallery lightbox hrefs) to local optimized asset
  if (/wp-content\/uploads\//i.test(url)) {
    return resolveJenningsMediaUrl(url);
  }

  if (/^https?:\/\/(?:www\.)?jenningscustomhomes\.com(?:[/?#]|$)/i.test(url)) {
    try {
      const parsed = new URL(url);
      const collapsed = parsed.pathname.replace(/\/{2,}/g, "/") || "/";
      const trimmedPath =
        collapsed.endsWith("/") && collapsed.length > 1 ? collapsed.slice(0, -1) : collapsed;
      if (
        trimmedPath === "/sitemap.xml" ||
        trimmedPath === "/sitemap_index.xml" ||
        trimmedPath === "/wp-sitemap.xml" ||
        /^\/wp-sitemap-[a-z0-9_-]+\.xml$/i.test(trimmedPath)
      ) {
        return "/sitemap.xml";
      }
      if (/\.[a-z0-9]{2,6}$/i.test(trimmedPath)) {
        return `${trimmedPath}${parsed.search}${parsed.hash}`;
      }
      const cleanPath = trimmedPath === "/" ? "/" : `${trimmedPath}/`;
      const hash = parsed.hash === "#form-field-name" ? "#footer-contact" : parsed.hash;
      return `${cleanPath}${parsed.search}${hash}`;
    } catch {
      return "/";
    }
  }

  if (url.startsWith("/") && !url.startsWith("//")) {
    const match = url.match(/^([^?#]*)(.*)$/);
    const pathPart = match?.[1] ?? url;
    const rest = match?.[2] ?? "";
    if (
      pathPart &&
      pathPart !== "/" &&
      !pathPart.endsWith("/") &&
      !/\.[a-z0-9]{2,6}$/i.test(pathPart)
    ) {
      return `${pathPart}/${rest}`;
    }
  }

  return url;
}
