import { useEffect } from "react";
import type { ElementorWidgetElement } from "../schemas/document";
import { ElementorBoolSchema, normalizeAndValidateUrl } from "../schemas/primitives";
import { sanitizeElementorHtml } from "./sanitize";
import type { ElementorRenderContext, UnknownWidgetEvent } from "./types";

const MAX_LOGGED_KEYS = 500;
const loggedUnknownKeys = new Set<string>();

function defaultLogUnknownWidget(event: UnknownWidgetEvent): void {
  const dedupeKey = `${event.documentId}:${event.elementId}:${event.widgetType}:${event.reason}`;
  if (loggedUnknownKeys.has(dedupeKey)) return;
  if (loggedUnknownKeys.size >= MAX_LOGGED_KEYS) {
    loggedUnknownKeys.clear();
  }
  loggedUnknownKeys.add(dedupeKey);
  console.warn(
    `[elementor-react] Unknown or invalid widget (${event.reason}): type="${event.widgetType}" skin="${event.skin}" element="${event.elementId}" doc="${event.documentId}" hasRawHtml=${String(event.hasRawHtml)}`,
  );
}

/**
 * Extract human-readable text/links/images deterministically from Mode A widget `settings`
 * when Mode B `rawHtml` is absent — guarantees Mode A unknown widgets never silently drop content.
 */
function extractModeAFallbackParts(settings: Record<string, unknown>): {
  texts: string[];
  links: Array<{ url: string; label: string; isExternal: boolean }>;
  images: Array<{ src: string; alt: string }>;
} {
  const texts: string[] = [];
  const links: Array<{ url: string; label: string; isExternal: boolean }> = [];
  const images: Array<{ src: string; alt: string }> = [];

  const textKeys = [
    "title",
    "title_text",
    "editor",
    "text",
    "description",
    "description_text",
    "html",
    "testimonial_content",
  ];
  for (const key of textKeys) {
    const val = settings[key];
    if (typeof val === "string" && val.trim()) {
      texts.push(val.trim());
    }
  }

  const linkVal = settings.link;
  if (
    linkVal &&
    typeof linkVal === "object" &&
    "url" in linkVal &&
    typeof linkVal.url === "string"
  ) {
    const safeUrl = normalizeAndValidateUrl(linkVal.url, { allowMailTelHash: true });
    if (safeUrl) {
      const extVal = "is_external" in linkVal ? linkVal.is_external : false;
      const isExternal = ElementorBoolSchema.parse(extVal);
      links.push({
        url: safeUrl,
        label:
          typeof settings.text === "string" && settings.text.trim()
            ? settings.text.trim()
            : safeUrl,
        isExternal,
      });
    }
  }

  const imgVal = settings.image;
  if (imgVal && typeof imgVal === "object" && "url" in imgVal && typeof imgVal.url === "string") {
    const safeSrc = normalizeAndValidateUrl(imgVal.url, { allowMailTelHash: false });
    if (safeSrc) {
      images.push({
        src: safeSrc,
        alt: "alt" in imgVal && typeof imgVal.alt === "string" ? imgVal.alt : "",
      });
    }
  }

  return { texts, links, images };
}

export interface UnknownWidgetFallbackProps {
  element: ElementorWidgetElement;
  context: ElementorRenderContext;
  reason: "unregistered" | "schema-invalid";
}

/**
 * Safe fallback renderer for unknown or schema-drifted Elementor widgets.
 * Logs a deduplicated structured warning and renders sanitized HTML (Mode B) or
 * extracted text/link/media settings (Mode A) — never silently drops content.
 */
export function UnknownWidgetFallback({ element, context, reason }: UnknownWidgetFallbackProps) {
  const event: UnknownWidgetEvent = {
    documentId: context.document.documentId,
    elementId: element.id,
    widgetType: element.widgetType,
    skin: element.skin,
    hasRawHtml: Boolean(element.rawHtml && element.rawHtml.trim().length > 0),
    reason,
  };

  // Emit during SSR and once per client mount (deduplicated)
  if (typeof window === "undefined") {
    (context.onUnknownWidget ?? defaultLogUnknownWidget)(event);
  }

  useEffect(() => {
    (context.onUnknownWidget ?? defaultLogUnknownWidget)(event);
  }, [
    context.onUnknownWidget,
    event.documentId,
    event.elementId,
    event.widgetType,
    event.skin,
    event.hasRawHtml,
    event.reason,
  ]);

  if (element.rawHtml && element.rawHtml.trim().length > 0) {
    const cleanHtml = sanitizeElementorHtml(element.rawHtml, {
      resolveHref: context.resolveHref,
      resolveImageSrc: (src) => context.resolveMedia?.(src).src ?? src,
    });
    return (
      <div
        data-el-id={element.id}
        data-elementor-unknown-widget={element.widgetType}
        data-fallback-mode="raw-html"
        className="elementor-widget-fallback"
        // biome-ignore lint/security/noDangerouslySetInnerHtml: strictly sanitized by htmlparser2 allowlist serializer
        dangerouslySetInnerHTML={{ __html: cleanHtml }}
      />
    );
  }

  // Mode A deterministic fallback when rawHtml is absent
  const extracted = extractModeAFallbackParts(element.settings);
  return (
    <div
      data-el-id={element.id}
      data-elementor-unknown-widget={element.widgetType}
      data-fallback-mode="mode-a-settings"
      className="elementor-widget-fallback"
    >
      {extracted.images.map((img, i) => {
        const resolved = context.resolveMedia?.(img.src);
        const candidateSrc =
          resolved?.poster && resolved.videoSrc ? resolved.poster : (resolved?.src ?? img.src);
        const safeSrc = normalizeAndValidateUrl(candidateSrc, { allowMailTelHash: false });
        if (!safeSrc || /\.(mp4|webm|mov|m4v)([?#]|$)/i.test(safeSrc)) return null;
        return (
          <img
            key={`${element.id}-img-${i}`}
            src={safeSrc}
            alt={img.alt || resolved?.alt || ""}
            width={resolved?.width}
            height={resolved?.height}
            loading="lazy"
            decoding="async"
            className="max-w-full h-auto"
          />
        );
      })}
      {extracted.texts.map((text, i) => {
        const clean = sanitizeElementorHtml(text, {
          resolveHref: context.resolveHref,
          resolveImageSrc: (src) => context.resolveMedia?.(src).src ?? src,
        });
        return (
          <div
            key={`${element.id}-txt-${i}`}
            // biome-ignore lint/security/noDangerouslySetInnerHtml: strictly sanitized by htmlparser2 allowlist serializer
            dangerouslySetInnerHTML={{ __html: clean }}
          />
        );
      })}
      {extracted.links.map((link, i) => {
        const candidateHref = context.resolveHref ? context.resolveHref(link.url) : link.url;
        const safeHref = normalizeAndValidateUrl(candidateHref, { allowMailTelHash: true });
        if (!safeHref) return null;
        const isInternal = safeHref.startsWith("/") && !link.isExternal;
        if (isInternal && context.LinkComponent) {
          const LinkComp = context.LinkComponent;
          return (
            <LinkComp key={`${element.id}-lnk-${i}`} href={safeHref} className="underline">
              {link.label}
            </LinkComp>
          );
        }
        return (
          <a
            key={`${element.id}-lnk-${i}`}
            href={safeHref}
            target={link.isExternal ? "_blank" : undefined}
            rel={link.isExternal ? "noopener noreferrer" : undefined}
            className="underline"
          >
            {link.label}
          </a>
        );
      })}
    </div>
  );
}
