import {
  ArrowUp,
  Award,
  Bookmark,
  Building2,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Cog,
  Compass,
  DollarSign,
  Facebook,
  Globe,
  Hammer,
  HardHat,
  Home,
  Instagram,
  Linkedin,
  Mail,
  MapPin,
  Menu,
  MessageSquare,
  Newspaper,
  PaintRoller,
  PencilRuler,
  Phone,
  PlaneLanding,
  Play,
  Rss,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Star,
  Store,
  Twitter,
  Umbrella,
  User,
  Wrench,
  X,
  Youtube,
} from "lucide-react";
import { Children, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { normalizeAndValidateUrl, parseSafeCustomAttributes } from "../schemas/primitives";
import { sanitizeElementorHtml } from "./sanitize";
import type {
  ElementorRenderContext,
  ElementorUIComponents,
  TypedWidgetRegistry,
  WidgetComponentProps,
  WidgetRegistry,
} from "./types";

function extractPopupIdFromHref(href: string): string | null {
  if (!/^#elementor-action(?:%3A|:)action(?:%3D|=)popup(?:%3A|:)(?:open|toggle)/i.test(href)) {
    return null;
  }
  try {
    const decoded = decodeURIComponent(href);
    const match = decoded.match(/settings=([A-Za-z0-9+/=_-]+)/);
    if (match?.[1] && typeof atob === "function") {
      const normalized = match[1].replace(/-/g, "+").replace(/_/g, "/");
      const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
      const json = JSON.parse(atob(padded)) as { id?: string | number };
      if (json.id !== undefined) return String(json.id);
    }
  } catch {
    // ignore malformed base64 settings
  }
  return "default";
}

function renderLink(
  context: ElementorRenderContext,
  props: {
    href: string;
    id?: string;
    className?: string;
    isExternal?: boolean;
    nofollow?: boolean;
    customAttributes?: string;
    ariaLabel?: string;
    ariaCurrent?: "page" | undefined;
    onClick?: () => void;
    children: ReactNode;
  },
) {
  const popupId = extractPopupIdFromHref(props.href);
  if (popupId && context.onPopupOpen) {
    return (
      <button
        type="button"
        id={props.id}
        className={props.className}
        aria-label={props.ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={context.activePopupId === popupId}
        aria-controls={context.popupDialogId || undefined}
        onClick={() => {
          props.onClick?.();
          context.onPopupOpen?.(popupId);
        }}
      >
        {props.children}
      </button>
    );
  }

  const raw = normalizeAndValidateUrl(props.href, { allowMailTelHash: true });
  const resolved = raw && context.resolveHref ? context.resolveHref(raw) : raw;
  const safeHref = normalizeAndValidateUrl(resolved, { allowMailTelHash: true }) || "#";
  const isInternal = safeHref.startsWith("/") && !props.isExternal;

  const relTokens = new Set<string>();
  if (props.isExternal) {
    relTokens.add("noopener");
    relTokens.add("noreferrer");
  }
  if (props.nofollow) relTokens.add("nofollow");
  const rel = relTokens.size > 0 ? [...relTokens].join(" ") : undefined;
  const safeCustomAttrs = parseSafeCustomAttributes(props.customAttributes);

  if (isInternal && context.LinkComponent) {
    const LinkComp = context.LinkComponent;
    return (
      <LinkComp
        href={safeHref}
        className={props.className}
        rel={rel}
        aria-label={props.ariaLabel}
        aria-current={props.ariaCurrent}
        onClick={props.onClick}
        {...safeCustomAttrs}
      >
        {props.children}
      </LinkComp>
    );
  }

  return (
    <a
      id={props.id}
      href={safeHref}
      className={props.className}
      target={props.isExternal ? "_blank" : undefined}
      rel={rel}
      aria-label={props.ariaLabel}
      aria-current={props.ariaCurrent}
      onClick={props.onClick}
      {...safeCustomAttrs}
    >
      {props.children}
    </a>
  );
}

const VIDEO_EXT_REGEX = /\.(mp4|webm|mov|m4v)([?#]|$)/i;

function sanitizeSrcSet(rawSrcSet: string | undefined): string | undefined {
  if (!rawSrcSet) return undefined;
  const parts: string[] = [];
  for (const entry of rawSrcSet.split(",")) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const spaceIdx = trimmed.search(/\s/);
    const urlPart = spaceIdx >= 0 ? trimmed.slice(0, spaceIdx) : trimmed;
    const descPart = spaceIdx >= 0 ? trimmed.slice(spaceIdx).trim() : "";
    const safeUrl = normalizeAndValidateUrl(urlPart, { allowMailTelHash: false });
    if (!safeUrl) continue;
    if (descPart && !/^\d+(?:\.\d+)?[wx]$/i.test(descPart)) continue;
    parts.push(descPart ? `${safeUrl} ${descPart}` : safeUrl);
  }
  return parts.length > 0 ? parts.join(", ") : undefined;
}

function resolveSafeMedia(
  context: ElementorRenderContext,
  rawUrl: string,
  fallbackAlt = "",
): {
  src: string;
  srcSet?: string;
  sizes?: string;
  width?: number;
  height?: number;
  alt?: string;
  poster?: string;
  posterSrcSet?: string;
  isVideoReplacement?: boolean;
  videoSrc?: string;
  aspectRatio?: string;
} | null {
  const validatedInput = normalizeAndValidateUrl(rawUrl, { allowMailTelHash: false });
  if (!validatedInput) return null;
  const resolved = context.resolveMedia?.(validatedInput) ?? {
    src: validatedInput,
    alt: fallbackAlt,
  };
  const safeSrc = normalizeAndValidateUrl(resolved.src, { allowMailTelHash: false });
  const safeVideoSrc = resolved.videoSrc
    ? normalizeAndValidateUrl(resolved.videoSrc, { allowMailTelHash: false })
    : undefined;
  const rawPoster = resolved.poster
    ? normalizeAndValidateUrl(resolved.poster, { allowMailTelHash: false })
    : undefined;
  const safePoster = rawPoster && !VIDEO_EXT_REGEX.test(rawPoster) ? rawPoster : undefined;
  if (!safeSrc && !safeVideoSrc) return null;
  return {
    ...resolved,
    src: safeSrc || safeVideoSrc || "",
    srcSet: sanitizeSrcSet(resolved.srcSet),
    posterSrcSet: sanitizeSrcSet(resolved.posterSrcSet),
    videoSrc: safeVideoSrc || undefined,
    poster: safePoster,
  };
}

function cleanIconAriaLabel(iconName: string | undefined, fallback = "Action"): string {
  if (!iconName) return fallback;
  const cleaned = iconName
    .replace(/e-font-icon-svg/gi, "")
    .replace(/\be-fa[srbl]-|\bfa[srbl]?\s+fa-/gi, "")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return fallback;
  const lower = cleaned.toLowerCase();
  if (lower === "bars" || lower === "menu" || lower === "navicon") {
    return "Open navigation menu";
  }
  return cleaned;
}

function isAllowedGoogleMapsEmbedUrl(rawUrl: string | undefined): string | null {
  if (!rawUrl) return null;
  const normalized = normalizeAndValidateUrl(rawUrl, { allowMailTelHash: false });
  if (!normalized) return null;
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== "https:") return null;
    if (parsed.port || parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    if (host === "www.google.com" || host === "google.com") {
      if (parsed.pathname === "/maps/embed" || parsed.pathname.startsWith("/maps/embed/")) {
        return parsed.href;
      }
      return null;
    }
    if (host === "maps.google.com") {
      if (parsed.pathname === "/maps" || parsed.pathname.startsWith("/maps/")) {
        return parsed.href;
      }
      return null;
    }
    return null;
  } catch {
    return null;
  }
}

function buildEmbedVideoUrl(
  videoType: string,
  youtubeUrl?: string,
  vimeoUrl?: string,
): string | null {
  if (videoType === "youtube" && youtubeUrl) {
    try {
      const parsed = new URL(youtubeUrl);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
      const host = parsed.hostname.toLowerCase();
      let id = "";
      if (host === "youtu.be") {
        id = parsed.pathname.replace(/^\/+/, "").split("/")[0] ?? "";
      } else if (
        host === "youtube.com" ||
        host.endsWith(".youtube.com") ||
        host === "youtube-nocookie.com" ||
        host.endsWith(".youtube-nocookie.com")
      ) {
        id =
          parsed.searchParams.get("v") ||
          parsed.pathname.match(/^\/(?:embed|shorts)\/([a-zA-Z0-9_-]{6,})/)?.[1] ||
          "";
      }
      if (/^[a-zA-Z0-9_-]{6,20}$/.test(id)) {
        return `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`;
      }
    } catch {
      return null;
    }
  }
  if (videoType === "vimeo" && vimeoUrl) {
    try {
      const parsed = new URL(vimeoUrl);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
      const host = parsed.hostname.toLowerCase();
      const id = parsed.pathname.match(/\/(\d{5,15})/)?.[1];
      if (id && (host === "vimeo.com" || host.endsWith(".vimeo.com"))) {
        return `https://player.vimeo.com/video/${id}?autoplay=1`;
      }
    } catch {
      return null;
    }
  }
  return null;
}

const STROKE_ICON_STYLE = { fill: "none" } as const;

function renderNamedIcon(iconName: string | undefined, className = "w-4 h-4 shrink-0") {
  const lower = (iconName ?? "").toLowerCase();
  const iconProps = { className, "aria-hidden": true as const, style: STROKE_ICON_STYLE };
  if (lower.includes("phone")) return <Phone {...iconProps} />;
  if (lower.includes("paper-plane") || lower.includes("send")) return <Send {...iconProps} />;
  if (lower.includes("plane")) return <PlaneLanding {...iconProps} />;
  if (lower.includes("envelope") || lower.includes("mail")) return <Mail {...iconProps} />;
  if (lower.includes("pinterest")) return <Bookmark {...iconProps} />;
  if (lower.includes("houzz")) return <Building2 {...iconProps} />;
  if (lower.includes("reddit") || lower.includes("comment"))
    return <MessageSquare {...iconProps} />;
  if (lower.includes("tripadvisor")) return <Compass {...iconProps} />;
  if (lower.includes("paint-roller") || lower.includes("paint"))
    return <PaintRoller {...iconProps} />;
  if (lower.includes("yelp") || lower.includes("swatch")) return <Sparkles {...iconProps} />;
  if (lower.includes("wordpress")) return <Newspaper {...iconProps} />;
  if (
    lower.includes("map-marker") ||
    lower.includes("map-marked") ||
    lower.includes("location") ||
    lower.includes("map-pin")
  )
    return <MapPin {...iconProps} />;
  if (lower.includes("house") || lower.includes("home")) return <Home {...iconProps} />;
  if (lower.includes("arrow-alt-up") || lower.includes("arrow-up"))
    return <ArrowUp {...iconProps} />;
  if (lower.includes("umbrella")) return <Umbrella {...iconProps} />;
  if (lower.includes("dollar") || lower.includes("usd")) return <DollarSign {...iconProps} />;
  if (lower.includes("cog") || lower.includes("gear")) return <Cog {...iconProps} />;
  if (lower.includes("star")) return <Star {...iconProps} />;
  if (lower.includes("user")) return <User {...iconProps} />;
  if (lower.includes("hard-hat") || lower.includes("helmet")) return <HardHat {...iconProps} />;
  if (lower.includes("hammer") || lower.includes("tool") || lower.includes("wrench"))
    return <Wrench {...iconProps} />;
  if (
    lower.includes("clipboard") ||
    lower.includes("tasks") ||
    lower.includes("plan") ||
    lower.includes("file-signature")
  )
    return <ClipboardCheck {...iconProps} />;
  if (lower.includes("shield")) return <ShieldCheck {...iconProps} />;
  if (lower.includes("award") || lower.includes("medal")) return <Award {...iconProps} />;
  if (lower.includes("pencil-ruler") || lower.includes("ruler") || lower.includes("drafting"))
    return <PencilRuler {...iconProps} />;
  if (lower.includes("compass")) return <Compass {...iconProps} />;
  if (lower.includes("clock") || lower.includes("stopwatch")) return <Clock {...iconProps} />;
  if (lower.includes("check")) return <CheckCircle2 {...iconProps} />;
  if (lower.includes("facebook")) return <Facebook {...iconProps} />;
  if (lower.includes("instagram")) return <Instagram {...iconProps} />;
  if (lower.includes("linkedin")) return <Linkedin {...iconProps} />;
  if (lower.includes("twitter") || lower.includes("x-twitter")) return <Twitter {...iconProps} />;
  if (lower.includes("youtube")) return <Youtube {...iconProps} />;
  if (lower.includes("rss")) return <Rss {...iconProps} />;
  if (lower.includes("bars") || lower.includes("menu")) return <Menu {...iconProps} />;
  if (lower.includes("store") || lower.includes("shop")) return <Store {...iconProps} />;
  if (lower.includes("build") || lower.includes("construct")) return <Hammer {...iconProps} />;
  return <Globe {...iconProps} />;
}

function getAspectClass(ratio?: string): string {
  switch (ratio) {
    case "916":
    case "9/16":
    case "9:16":
      return "aspect-[9/16]";
    case "43":
    case "4/3":
    case "4:3":
      return "aspect-[4/3]";
    case "32":
    case "3/2":
    case "3:2":
      return "aspect-[3/2]";
    case "11":
    case "1/1":
    case "1:1":
      return "aspect-square";
    case "219":
    case "21/9":
    case "21:9":
      return "aspect-[21/9]";
    default:
      return "aspect-video";
  }
}

function getAlignClass(align?: string): string {
  switch (align) {
    case "center":
      return "text-center items-center justify-center";
    case "right":
    case "end":
      return "text-right items-end justify-end";
    case "justify":
      return "text-justify";
    case "left":
    case "start":
      return "text-left items-start justify-start";
    default:
      return "";
  }
}

/**
 * 0-byte initial mobile video facade.
 * - Never renders `<video src>` or `autoPlay` in SSR HTML.
 * - Controlled videos mount `<video>` strictly on user click.
 * - Ambient loop videos stay a static lazy WebP poster `<img>` on `< 768px`,
 *   `prefers-reduced-motion: reduce`, or `saveData`; on desktop they hydrate via IntersectionObserver.
 */
function VideoFacade({
  videoSrc,
  embedIframeSrc,
  posterSrc,
  posterSrcSet,
  posterWidth,
  posterHeight,
  aspectRatio,
  isAmbientLoop,
  controls,
  muted,
  loop,
  playOnMobile = false,
  title,
}: {
  videoSrc?: string;
  embedIframeSrc?: string;
  posterSrc?: string;
  posterSrcSet?: string;
  posterWidth?: number;
  posterHeight?: number;
  aspectRatio: string;
  isAmbientLoop: boolean;
  controls: boolean;
  muted?: boolean;
  loop?: boolean;
  playOnMobile?: boolean;
  title: string;
}) {
  const [activated, setActivated] = useState(false);
  const [userClicked, setUserClicked] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (!isAmbientLoop || activated || !videoSrc) return;
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const isMobile = window.matchMedia("(max-width: 767px)").matches;
    const isCoarsePointer = window.matchMedia("(pointer: coarse)").matches;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const saveData = Boolean(
      (navigator as { connection?: { saveData?: boolean } }).connection?.saveData,
    );
    if (isMobile || (isCoarsePointer && !playOnMobile) || reducedMotion || saveData) return;

    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setActivated(true);
          observer.disconnect();
        }
      },
      { rootMargin: "200px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [isAmbientLoop, activated, playOnMobile, videoSrc]);

  useEffect(() => {
    if (activated && userClicked && videoRef.current) {
      videoRef.current.focus();
      void videoRef.current.play().catch(() => {});
    }
  }, [activated, userClicked]);

  const safePoster =
    posterSrc && !VIDEO_EXT_REGEX.test(posterSrc)
      ? normalizeAndValidateUrl(posterSrc, { allowMailTelHash: false })
      : undefined;
  const isVertical = aspectRatio === "916" || aspectRatio === "9/16" || aspectRatio === "9:16";
  const resolvedWidth = posterWidth ?? (isVertical ? 540 : 960);
  const resolvedHeight = posterHeight ?? (isVertical ? 960 : 540);
  const aspectClass = getAspectClass(aspectRatio);

  const posterNode = safePoster ? (
    <img
      src={safePoster}
      srcSet={posterSrcSet}
      sizes="(max-width: 767px) 100vw, 800px"
      alt={title}
      width={resolvedWidth}
      height={resolvedHeight}
      loading="lazy"
      decoding="async"
      className="h-full w-full object-cover"
    />
  ) : (
    <div className="h-full w-full bg-neutral-900" />
  );

  return (
    <div
      ref={containerRef}
      data-el-part="video-wrapper"
      className={`elementor-wrapper relative w-full overflow-hidden bg-black ${aspectClass}`}
    >
      {activated && embedIframeSrc ? (
        <iframe
          title={title}
          src={embedIframeSrc}
          allow="autoplay; fullscreen; picture-in-picture"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          className="h-full w-full border-0"
        />
      ) : activated && videoSrc ? (
        <video
          ref={videoRef}
          tabIndex={controls ? 0 : -1}
          src={videoSrc}
          poster={safePoster}
          controls={controls}
          autoPlay
          muted={muted ?? isAmbientLoop}
          loop={loop ?? isAmbientLoop}
          playsInline
          preload="metadata"
          className="h-full w-full object-cover"
        />
      ) : isAmbientLoop && !controls ? (
        <div className="relative h-full w-full">{posterNode}</div>
      ) : (
        <button
          type="button"
          onClick={() => {
            setUserClicked(true);
            setActivated(true);
          }}
          aria-label={`Play video: ${title}`}
          className="group relative block h-full w-full cursor-pointer border-0 bg-black p-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900"
        >
          {posterNode}
          <span className="absolute inset-0 flex items-center justify-center bg-black/25 transition-colors group-hover:bg-black/35">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--e-global-color-accent,#2563eb)] text-[#171717] shadow-lg transition-transform group-hover:scale-105">
              <Play className="ml-1 h-7 w-7 fill-current" aria-hidden="true" />
            </span>
          </span>
        </button>
      )}
    </div>
  );
}

/**
 * Create the default 39-widget Elementor registry with optional host shadcn/ui component overrides.
 */
export function createDefaultRegistry(options?: {
  components?: ElementorUIComponents;
}): TypedWidgetRegistry {
  const ui = options?.components ?? {};

  const registry: TypedWidgetRegistry = {
    heading: ({ element, settings, context }) => {
      const Tag = settings.header_size ?? "h2";
      const cleanHtml = sanitizeElementorHtml(settings.title, {
        resolveHref: context.resolveHref,
        resolveImageSrc: (src) => context.resolveMedia?.(src).src ?? src,
      });
      const content = (
        <Tag
          data-el-part="heading-title"
          className={`elementor-heading-title ${getAlignClass(settings.align)}`}
          // biome-ignore lint/security/noDangerouslySetInnerHtml: sanitized via htmlparser2 allowlist serializer
          dangerouslySetInnerHTML={{ __html: cleanHtml }}
        />
      );
      if (settings.link?.url) {
        return (
          <div data-el-part="widget-container" className={getAlignClass(settings.align)}>
            {renderLink(context, {
              href: settings.link.url,
              isExternal: settings.link.is_external,
              nofollow: settings.link.nofollow,
              customAttributes: settings.link.custom_attributes,
              className: "no-underline hover:underline",
              children: content,
            })}
          </div>
        );
      }
      return (
        <div data-el-part="widget-container" data-widget-id={element.id}>
          {content}
        </div>
      );
    },

    "text-editor": ({ settings, context }) => {
      const cleanHtml = sanitizeElementorHtml(settings.editor, {
        resolveHref: context.resolveHref,
        resolveImageSrc: (src) => context.resolveMedia?.(src).src ?? src,
      });
      return (
        <div
          data-el-part="widget-container"
          className={`elementor-text-editor ${getAlignClass(settings.align)}`}
          // biome-ignore lint/security/noDangerouslySetInnerHtml: sanitized via htmlparser2 allowlist serializer
          dangerouslySetInnerHTML={{ __html: cleanHtml }}
        />
      );
    },

    image: ({ settings, context }) => {
      const rawUrl = settings.image?.url ?? "";
      if (!rawUrl) return null;
      const resolved = resolveSafeMedia(context, rawUrl, settings.image?.alt ?? "");
      if (!resolved) return null;

      // Render VideoFacade whenever a GIF/video asset resolves to a video stream (never `<img src="*.mp4">`)
      const isVideoUrl =
        resolved.isVideoReplacement ||
        Boolean(resolved.videoSrc) ||
        VIDEO_EXT_REGEX.test(resolved.src);
      if (isVideoUrl) {
        const videoSrc = resolved.videoSrc ?? resolved.src;
        return (
          <div
            data-el-part="widget-container"
            className={`flex flex-col ${getAlignClass(settings.align)}`}
          >
            <VideoFacade
              videoSrc={videoSrc}
              posterSrc={resolved.poster}
              posterSrcSet={resolved.posterSrcSet}
              posterWidth={resolved.width}
              posterHeight={resolved.height}
              aspectRatio={resolved.aspectRatio ?? "16/9"}
              isAmbientLoop
              controls={false}
              title={settings.image?.alt || resolved.alt || "Embedded video"}
            />
          </div>
        );
      }

      const imgNode = (
        <img
          src={resolved.src}
          srcSet={resolved.srcSet}
          sizes={resolved.sizes ?? "(max-width: 767px) 100vw, (max-width: 1024px) 50vw, 600px"}
          alt={settings.image?.alt || resolved.alt || ""}
          width={settings.image?.width ?? resolved.width}
          height={settings.image?.height ?? resolved.height}
          loading="lazy"
          decoding="async"
          className="inline-block max-w-full h-auto"
        />
      );

      return (
        <figure
          data-el-part="widget-container"
          className={`block ${getAlignClass(settings.align)}`.trim()}
        >
          {settings.link?.url
            ? renderLink(context, {
                href: settings.link.url,
                isExternal: settings.link.is_external,
                nofollow: settings.link.nofollow,
                customAttributes: settings.link.custom_attributes,
                className: "inline-block",
                children: imgNode,
              })
            : imgNode}
          {settings.caption ? (
            <figcaption className="mt-2 text-sm text-neutral-600">{settings.caption}</figcaption>
          ) : null}
        </figure>
      );
    },

    button: ({ settings, context }) => {
      const iconName =
        typeof settings.selected_icon?.value === "string"
          ? settings.selected_icon.value
          : undefined;
      const animClass = settings.hover_animation
        ? `elementor-animation-${settings.hover_animation}`
        : "";
      const sizeClass =
        settings.size === "lg" || settings.size === "xl"
          ? "px-7 py-3.5 text-base"
          : settings.size === "xs"
            ? "px-3 py-1.5 text-sm"
            : "p-[var(--e-kit-btn-padding,0.75em_1.5em)]";

      const btnClass = [
        "elementor-button inline-flex items-center justify-center gap-2 font-medium no-underline transition-colors",
        "bg-[var(--e-kit-btn-bg,var(--e-global-color-accent,#2563eb))] text-[var(--e-kit-btn-color,#171717)] hover:bg-[var(--e-kit-btn-bg-hover,var(--e-global-color-accent,#1d4ed8))]",
        "rounded-[var(--e-kit-btn-radius,0px)]",
        sizeClass,
        animClass,
      ]
        .filter(Boolean)
        .join(" ");

      const buttonText = settings.text?.trim() ?? "";
      const fallbackAriaLabel = !buttonText ? cleanIconAriaLabel(iconName, "Action") : undefined;

      const iconSizeClass = buttonText ? "w-[1em] h-[1em]" : "w-[1em] h-[1em]";
      const inner = (
        <>
          {iconName && settings.icon_align !== "right"
            ? renderNamedIcon(iconName, iconSizeClass)
            : null}
          {buttonText ? <span data-el-part="button-text">{buttonText}</span> : null}
          {iconName && settings.icon_align === "right"
            ? renderNamedIcon(iconName, iconSizeClass)
            : null}
        </>
      );

      const linkedBtn = settings.link?.url
        ? renderLink(context, {
            href: settings.link.url,
            id: settings.button_css_id || undefined,
            isExternal: settings.link.is_external,
            nofollow: settings.link.nofollow,
            customAttributes: settings.link.custom_attributes,
            ariaLabel: fallbackAriaLabel,
            className: ui.Button ? undefined : btnClass,
            children: inner,
          })
        : null;

      return (
        <div
          data-el-part="widget-container"
          className={`elementor-button-wrapper block ${getAlignClass(settings.align)}`.trim()}
        >
          {linkedBtn ? (
            ui.Button ? (
              <ui.Button asChild className={btnClass}>
                {linkedBtn}
              </ui.Button>
            ) : (
              linkedBtn
            )
          ) : ui.Button ? (
            <ui.Button className={btnClass} type="button" aria-label={fallbackAriaLabel}>
              {inner}
            </ui.Button>
          ) : (
            <button
              id={settings.button_css_id || undefined}
              type="button"
              aria-label={fallbackAriaLabel}
              className={btnClass}
            >
              {inner}
            </button>
          )}
        </div>
      );
    },

    "animated-headline": ({ settings }) => {
      const Tag = settings.tag ?? "h2";
      const words = (settings.rotating_text ?? "")
        .split("\n")
        .map((w) => w.trim())
        .filter(Boolean);
      const [wordIdx, setWordIdx] = useState(0);

      useEffect(() => {
        if (words.length <= 1 || typeof window === "undefined") return;
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        const timer = globalThis.setInterval(() => {
          setWordIdx((prev) => (prev + 1) % words.length);
        }, 2800);
        return () => globalThis.clearInterval(timer);
      }, [words.length]);

      const isRotating = settings.headline_style === "rotate" && words.length > 0;
      const dynamicWord = isRotating
        ? (words[wordIdx] ?? words[0] ?? "")
        : settings.highlighted_text || words[wordIdx] || words[0] || "";
      return (
        <div
          data-el-part="widget-container"
          className={`min-h-[1.25em] ${getAlignClass(settings.align)}`}
        >
          <Tag data-el-part="heading-title" className="elementor-headline">
            {settings.before_text ? (
              <span className="elementor-headline-plain-text">{settings.before_text} </span>
            ) : null}
            {dynamicWord ? (
              <span className="elementor-headline-dynamic-text font-semibold text-[var(--dynamic-text-color,var(--e-global-color-primary,#000000))]">
                {dynamicWord}
              </span>
            ) : null}
            {settings.after_text ? (
              <span className="elementor-headline-plain-text"> {settings.after_text}</span>
            ) : null}
          </Tag>
        </div>
      );
    },

    "theme-site-logo": ({ settings, context }) => {
      const rawUrl = settings.image?.url ?? "";
      const resolved = rawUrl ? resolveSafeMedia(context, rawUrl, "Site Logo") : null;
      if (!resolved) return null;
      const rawAlt = settings.image?.alt?.trim() ?? "";
      const isFilenameAlt = !rawAlt || /\b(?:web\s+logo|img[_-]\d+|wide\s+web)\b/i.test(rawAlt);
      const logoAlt = (!isFilenameAlt && rawAlt) || resolved.alt || "Logo";
      return (
        <div
          data-el-part="widget-container"
          className={`block ${getAlignClass(settings.align)}`.trim()}
        >
          {renderLink(context, {
            href: settings.link?.url || "/",
            className: "inline-flex items-center no-underline",
            ariaLabel: resolved.alt || "Home",
            children: (
              <img
                src={resolved.src}
                srcSet={resolved.srcSet}
                sizes={resolved.sizes ?? "(max-width: 767px) 180px, 240px"}
                alt={logoAlt}
                width={settings.image?.width ?? resolved.width ?? 240}
                height={settings.image?.height ?? resolved.height ?? 80}
                loading="eager"
                decoding="async"
                className="max-w-full h-auto"
              />
            ),
          })}
        </div>
      );
    },

    "search-form": ({ settings }) => {
      const [open, setOpen] = useState(false);
      const [query, setQuery] = useState("");
      const [links, setLinks] = useState<Array<{ label: string; href: string }>>([]);

      useEffect(() => {
        if (!open || typeof document === "undefined") return;
        const seen = new Set<string>();
        const collected: Array<{ label: string; href: string }> = [];
        for (const anchor of Array.from(
          document.querySelectorAll<HTMLAnchorElement>("header a[href], nav a[href]"),
        )) {
          const href = anchor.getAttribute("href") ?? "";
          const label = anchor.textContent?.trim() ?? "";
          if (!href || !label || href.startsWith("#") || seen.has(href)) continue;
          seen.add(href);
          collected.push({ label, href });
        }
        setLinks(collected);
      }, [open]);

      const filtered = query.trim()
        ? links.filter((l) => l.label.toLowerCase().includes(query.trim().toLowerCase()))
        : links;

      const triggerBtn = (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={settings.placeholder?.trim() || "Search site"}
          className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border-0 bg-[var(--e-global-color-accent,#f59e0b)] text-[#171717] transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <Search className="h-4 w-4" aria-hidden="true" />
        </button>
      );

      const modalBody = (
        <div className="space-y-4">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={settings.placeholder?.trim() || "Filter pages..."}
            aria-label="Filter site pages"
            className="w-full border border-neutral-300 bg-white px-3 py-2 text-base text-neutral-900 focus:border-neutral-900 focus:outline-none"
          />
          <ul className="m-0 max-h-60 list-none space-y-1 overflow-y-auto p-0">
            {filtered.length > 0 ? (
              filtered.map((item) => (
                <li key={item.href} className="m-0">
                  <a
                    href={item.href}
                    onClick={() => setOpen(false)}
                    className="block px-3 py-2 text-base text-neutral-900 no-underline hover:bg-neutral-100"
                  >
                    {item.label}
                  </a>
                </li>
              ))
            ) : (
              <li className="px-3 py-2 text-sm text-neutral-600">No matching pages found.</li>
            )}
          </ul>
        </div>
      );

      return (
        <div data-el-part="widget-container" className="flex items-center justify-center">
          {ui.Dialog ? (
            <>
              {triggerBtn}
              <ui.Dialog open={open} onOpenChange={setOpen} title="Quick Navigation">
                {modalBody}
              </ui.Dialog>
            </>
          ) : (
            <>
              {triggerBtn}
              {open ? (
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-label="Quick Navigation"
                  className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/70 p-4"
                >
                  <div className="w-full max-w-md bg-white p-6 shadow-xl">
                    <div className="mb-3 flex items-center justify-between">
                      <span className="text-base font-semibold text-neutral-900">
                        Quick Navigation
                      </span>
                      <button
                        type="button"
                        onClick={() => setOpen(false)}
                        aria-label="Close search"
                        className="inline-flex h-11 w-11 items-center justify-center border-0 bg-transparent text-neutral-900"
                      >
                        <X className="h-5 w-5" aria-hidden="true" />
                      </button>
                    </div>
                    {modalBody}
                  </div>
                </div>
              ) : null}
            </>
          )}
        </div>
      );
    },

    video: ({ settings, context }) => {
      const embedUrl =
        settings.video_type !== "hosted"
          ? buildEmbedVideoUrl(settings.video_type, settings.youtube_url, settings.vimeo_url)
          : null;
      const rawVideo = settings.hosted_url?.url ?? "";
      if (!rawVideo && !embedUrl) return null;

      const resolved = rawVideo ? resolveSafeMedia(context, rawVideo) : null;
      if (rawVideo && !resolved && !embedUrl) return null;

      const rawPoster = settings.poster?.url || resolved?.poster;
      const resolvedPoster = rawPoster ? resolveSafeMedia(context, rawPoster) : null;
      const posterSrc =
        resolvedPoster?.src && !VIDEO_EXT_REGEX.test(resolvedPoster.src)
          ? resolvedPoster.src
          : (resolvedPoster?.poster ?? resolved?.poster);
      const isAmbient = Boolean(
        !embedUrl && settings.autoplay && settings.mute && settings.loop && !settings.controls,
      );
      return (
        <div data-el-part="widget-container">
          <VideoFacade
            videoSrc={resolved ? (resolved.videoSrc ?? resolved.src) : undefined}
            embedIframeSrc={embedUrl ?? undefined}
            posterSrc={posterSrc}
            posterSrcSet={resolvedPoster?.srcSet ?? resolved?.posterSrcSet}
            posterWidth={resolvedPoster?.width ?? resolved?.width}
            posterHeight={resolvedPoster?.height ?? resolved?.height}
            aspectRatio={resolved?.aspectRatio ?? settings.aspect_ratio ?? "169"}
            isAmbientLoop={isAmbient}
            controls={settings.controls ?? !isAmbient}
            muted={settings.mute ?? isAmbient}
            loop={settings.loop ?? isAmbient}
            playOnMobile={Boolean(settings.play_on_mobile)}
            title={resolved?.alt || "Embedded video"}
          />
        </div>
      );
    },

    "star-rating": ({ settings }) => {
      const scale = Math.min(Math.max(Math.round(settings.rating_scale ?? 5), 1), 10);
      const rating = Math.min(Math.max(settings.rating ?? scale, 0), scale);
      return (
        <div
          data-el-part="widget-container"
          className={`flex flex-wrap items-center gap-2 text-sm text-[var(--e-global-color-text,#444444)] ${getAlignClass(settings.align)}`}
        >
          {settings.title ? <span className="font-normal">{settings.title}</span> : null}
          <span
            className="inline-flex items-center gap-0.5 text-[var(--e-global-color-accent,#f59e0b)]"
            aria-label={`Rated ${rating} out of ${scale}`}
          >
            {Array.from({ length: scale }).map((_, idx) => (
              <Star
                key={idx}
                className={`h-4 w-4 ${idx < rating ? "fill-current" : "opacity-30"}`}
                aria-hidden="true"
              />
            ))}
          </span>
        </div>
      );
    },

    "social-icons": ({ settings, context }) => {
      const shapeClass =
        settings.shape === "square"
          ? "rounded-none"
          : settings.shape === "rounded"
            ? "rounded-md"
            : "rounded-full";
      return (
        <div
          data-el-part="widget-container"
          className={`flex flex-wrap items-center gap-2 ${getAlignClass(settings.align) || "justify-center"}`}
        >
          {settings.social_icon_list.map((item, idx) => {
            const iconVal =
              typeof item.social_icon?.value === "string"
                ? item.social_icon.value
                : (item.name ?? "globe");
            const label = item.name || iconVal.replace(/^fab fa-|^fas fa-/, "");
            const rawUrl = item.link?.url || "#";
            const isPlaceholderHash = rawUrl === "#";
            return (
              <span key={item._id ?? idx}>
                {renderLink(context, {
                  href: rawUrl,
                  isExternal: isPlaceholderHash ? false : (item.link?.is_external ?? true),
                  nofollow: item.link?.nofollow,
                  ariaLabel: label,
                  className: `elementor-social-icon inline-flex h-9 w-9 items-center justify-center bg-neutral-700 text-white transition-transform hover:scale-105 hover:bg-[var(--e-global-color-accent,#2563eb)] no-underline ${shapeClass}`,
                  children: renderNamedIcon(iconVal, "h-4 w-4"),
                })}
              </span>
            );
          })}
        </div>
      );
    },

    "nav-menu": ({ settings, context }) => {
      const [drawerOpen, setDrawerOpen] = useState(false);
      const currentPath = context.pathname.replace(/\/+$/, "") || "/";

      const renderNavLinks = (mobile: boolean) =>
        settings.items.map((item, idx) => {
          const previewHref = context.resolveHref ? context.resolveHref(item.url) : item.url;
          const itemPath = previewHref.replace(/\/+$/, "") || "/";
          const isActive = item.isActive ?? itemPath === currentPath;
          return (
            <li key={`${item.url}-${idx}`} className="m-0">
              {renderLink(context, {
                href: item.url,
                ariaCurrent: isActive ? "page" : undefined,
                onClick: mobile ? () => setDrawerOpen(false) : undefined,
                className: mobile
                  ? `elementor-item flex min-h-[44px] items-center px-3 py-2 text-base no-underline transition-colors ${
                      isActive
                        ? "elementor-item-active font-semibold text-[var(--e-global-color-accent,#2563eb)]"
                        : "text-[var(--e-global-color-text,#444444)] hover:text-[var(--e-global-color-accent,#2563eb)]"
                    }`
                  : `elementor-item inline-flex items-center border-b-2 px-2 py-1 text-[16px] font-normal transition-colors no-underline ${
                      isActive
                        ? "elementor-item-active border-[var(--e-global-color-accent,#2563eb)] text-[var(--e-global-color-accent,#2563eb)]"
                        : "border-transparent text-[var(--e-global-color-text,#444444)] hover:border-[var(--e-global-color-accent,#2563eb)] hover:text-[var(--e-global-color-accent,#2563eb)]"
                    }`,
                children: item.label,
              })}
            </li>
          );
        });

      const sheetTriggerBtn = (
        <button
          type="button"
          aria-label="Toggle navigation menu"
          aria-expanded={drawerOpen}
          className="inline-flex h-11 w-11 items-center justify-center text-[var(--e-global-color-primary,#000000)]"
        >
          {drawerOpen ? (
            <X className="h-6 w-6" aria-hidden="true" />
          ) : (
            <Menu className="h-6 w-6" aria-hidden="true" />
          )}
        </button>
      );

      const fallbackTriggerBtn = (
        <button
          type="button"
          aria-label="Toggle navigation menu"
          aria-expanded={drawerOpen}
          onClick={() => setDrawerOpen((v) => !v)}
          className="inline-flex h-11 w-11 items-center justify-center text-[var(--e-global-color-primary,#000000)]"
        >
          {drawerOpen ? (
            <X className="h-6 w-6" aria-hidden="true" />
          ) : (
            <Menu className="h-6 w-6" aria-hidden="true" />
          )}
        </button>
      );

      if (settings.layout === "dropdown") {
        return (
          <nav
            data-el-part="widget-container"
            aria-label="Mobile Navigation"
            className="flex justify-end"
          >
            {ui.Sheet ? (
              <ui.Sheet
                open={drawerOpen}
                onOpenChange={setDrawerOpen}
                trigger={sheetTriggerBtn}
                title="Navigation"
              >
                <ul className="m-0 flex list-none flex-col gap-1 p-0">{renderNavLinks(true)}</ul>
              </ui.Sheet>
            ) : (
              <div className="relative">
                {fallbackTriggerBtn}
                {drawerOpen ? (
                  <div className="absolute right-0 top-full z-50 mt-2 w-64 border border-neutral-200 bg-white p-4 shadow-lg">
                    <ul className="m-0 flex list-none flex-col gap-1 p-0">
                      {renderNavLinks(true)}
                    </ul>
                  </div>
                ) : null}
              </div>
            )}
          </nav>
        );
      }

      if (settings.layout === "vertical") {
        return (
          <nav
            data-el-part="widget-container"
            aria-label="Navigation"
            className="elementor-nav-menu--main elementor-nav-menu__container w-full"
          >
            <ul className="elementor-nav-menu m-0 flex list-none flex-col gap-1 p-0">
              {renderNavLinks(true)}
            </ul>
          </nav>
        );
      }

      return (
        <nav
          data-el-part="widget-container"
          aria-label="Main Navigation"
          className="elementor-nav-menu--main elementor-nav-menu__container w-full"
        >
          <ul className="elementor-nav-menu m-0 hidden list-none flex-wrap items-center justify-end gap-5 p-0 e-tablet-up:flex">
            {renderNavLinks(false)}
          </ul>
          <div className="flex justify-end e-tablet-up:hidden">
            {ui.Sheet ? (
              <ui.Sheet
                open={drawerOpen}
                onOpenChange={setDrawerOpen}
                trigger={sheetTriggerBtn}
                title="Navigation"
              >
                <ul className="m-0 flex list-none flex-col gap-1 p-0">{renderNavLinks(true)}</ul>
              </ui.Sheet>
            ) : (
              <div>
                {fallbackTriggerBtn}
                {drawerOpen ? (
                  <div className="mt-2 border-t border-neutral-200 bg-white py-2">
                    <ul className="m-0 flex list-none flex-col gap-1 p-0">
                      {renderNavLinks(true)}
                    </ul>
                  </div>
                ) : null}
              </div>
            )}
          </div>
        </nav>
      );
    },

    "icon-list": ({ settings, context }) => (
      <ul
        data-el-part="widget-container"
        className={`m-0 list-none p-0 ${settings.view === "inline" ? "flex flex-wrap items-center gap-4" : "space-y-2.5"}`}
      >
        {settings.icon_list.map((item, idx) => {
          const iconName =
            item.icon_name ??
            (typeof item.selected_icon?.value === "string" ? item.selected_icon.value : "check");
          const body = (
            <span className="inline-flex items-start gap-2.5">
              <span className="mt-1 text-[var(--e-global-color-secondary,#666666)]">
                {renderNamedIcon(iconName, "h-4 w-4")}
              </span>
              <span>{item.text}</span>
            </span>
          );
          return (
            <li key={item._id ?? idx} className="m-0">
              {item.link?.url
                ? renderLink(context, {
                    href: item.link.url,
                    isExternal: item.link.is_external,
                    nofollow: item.link.nofollow,
                    className:
                      "inline-flex min-h-[36px] items-center text-[var(--e-global-color-text,#444444)] no-underline hover:text-[var(--e-global-color-primary,#000000)] hover:underline",
                    children: body,
                  })
                : body}
            </li>
          );
        })}
      </ul>
    ),

    spacer: ({ settings }) => {
      const h = settings.space?.size ?? 50;
      const unit = settings.space?.unit ?? "px";
      return (
        <div data-el-part="widget-container">
          <div
            data-el-part="spacer"
            aria-hidden="true"
            style={{ height: `var(--spacer-size, ${h}${unit})` }}
          />
        </div>
      );
    },

    sitemap: ({ settings, context }) => (
      <nav
        data-el-part="widget-container"
        aria-label="Sitemap"
        className="elementor-sitemap-wrap space-y-3"
      >
        {settings.sitemap_items.map((group, gi) => (
          <div key={gi} className="elementor-sitemap-section">
            {group.title?.trim() ? (
              <h3 className="elementor-sitemap-title mb-2 text-base font-medium">{group.title}</h3>
            ) : null}
            <ul className="elementor-sitemap-list m-0 list-disc space-y-1.5 pl-5">
              {group.links.map((link, li) => (
                <li key={`${link.url}-${li}`} className="elementor-sitemap-item m-0">
                  {renderLink(context, {
                    href: link.url,
                    className:
                      "inline-block py-1 hover:text-[var(--e-global-color-accent,#2563eb)]",
                    children: link.label,
                  })}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
    ),

    "icon-box": ({ settings, context }) => {
      const Tag = settings.title_size ?? "h3";
      const iconName =
        settings.icon_name ??
        (typeof settings.selected_icon?.value === "string"
          ? settings.selected_icon.value
          : "hammer");
      const cleanDesc = sanitizeElementorHtml(settings.description_text, {
        resolveHref: context.resolveHref,
        resolveImageSrc: (src) => context.resolveMedia?.(src).src ?? src,
      });
      const layoutClass =
        settings.position === "left"
          ? "flex-row items-start text-left gap-4"
          : settings.position === "right"
            ? "flex-row-reverse items-start text-right gap-4"
            : "flex-col items-center text-center gap-3";
      const titleNode = settings.title_text ? (
        <Tag className="elementor-icon-box-title font-medium text-current">
          {settings.link?.url
            ? renderLink(context, {
                href: settings.link.url,
                isExternal: settings.link.is_external,
                nofollow: settings.link.nofollow,
                className: "no-underline hover:underline",
                children: settings.title_text,
              })
            : settings.title_text}
        </Tag>
      ) : null;
      return (
        <div
          data-el-part="widget-container"
          className={`elementor-icon-box-wrapper flex ${layoutClass}`}
        >
          <div className="elementor-icon-box-icon flex h-12 w-12 shrink-0 items-center justify-center text-current">
            <span className="elementor-icon">{renderNamedIcon(iconName, "h-8 w-8")}</span>
          </div>
          <div className="elementor-icon-box-content space-y-1.5">
            {titleNode}
            {cleanDesc ? (
              <div
                className="elementor-icon-box-description text-[0.95em] text-[var(--e-global-color-text,#444444)]"
                // biome-ignore lint/security/noDangerouslySetInnerHtml: sanitized via htmlparser2 allowlist serializer
                dangerouslySetInnerHTML={{ __html: cleanDesc }}
              />
            ) : null}
          </div>
        </div>
      );
    },

    "theme-post-title": ({ settings, context }) => {
      const Tag = settings.header_size ?? "h1";
      const isTemplate =
        context.document.docType === "single-page" || context.document.docType === "single-post";
      const titleText = isTemplate
        ? context.document.title || settings.title
        : settings.title || context.document.title;
      return (
        <div data-el-part="widget-container" className={getAlignClass(settings.align)}>
          <Tag data-el-part="heading-title" className="elementor-heading-title">
            {titleText}
          </Tag>
        </div>
      );
    },

    "theme-post-content": ({ context }) => (
      <div data-el-part="widget-container" className="w-full">
        {context.slotContent ?? null}
      </div>
    ),

    "theme-post-excerpt": ({ settings, context }) => {
      const isTemplate =
        context.document.docType === "single-page" || context.document.docType === "single-post";
      const text = isTemplate
        ? context.document.seo.description || settings.excerpt
        : settings.excerpt || context.document.seo.description;
      if (!text) return null;
      return (
        <div data-el-part="widget-container" className="elementor-post-excerpt">
          <p>{text}</p>
        </div>
      );
    },

    icon: ({ settings, context }) => {
      const iconName =
        settings.icon_name ??
        (typeof settings.selected_icon?.value === "string"
          ? settings.selected_icon.value
          : undefined);
      if (!iconName) return null;
      const shapeRadius = settings.shape === "square" ? "rounded-none" : "rounded-full";
      const frameClass =
        settings.view === "stacked"
          ? `elementor-icon inline-flex h-12 w-12 items-center justify-center ${shapeRadius} bg-[var(--e-global-color-accent,#2563eb)] text-white`
          : settings.view === "framed"
            ? `elementor-icon inline-flex h-12 w-12 items-center justify-center ${shapeRadius} border-2 border-[var(--e-global-color-accent,#2563eb)] text-[var(--e-global-color-accent,#2563eb)]`
            : "elementor-icon inline-flex items-center justify-center";
      const iconEl = (
        <span className={frameClass}>{renderNamedIcon(iconName, "h-[1em] w-[1em]")}</span>
      );
      return (
        <div
          data-el-part="widget-container"
          className={`elementor-icon-wrapper block ${getAlignClass(settings.align)}`.trim()}
        >
          {settings.link?.url
            ? renderLink(context, {
                href: settings.link.url,
                isExternal: settings.link.is_external,
                nofollow: settings.link.nofollow,
                customAttributes: settings.link.custom_attributes,
                ariaLabel: cleanIconAriaLabel(iconName, "Link"),
                className: "no-underline",
                children: iconEl,
              })
            : iconEl}
        </div>
      );
    },

    gallery: ({ settings, context }) => {
      const galleryId = useId();
      const categories = settings.gallery_categories ?? [];
      const hasCategories = settings.gallery_type === "multiple" && categories.length > 0;
      const showAll = Boolean(settings.show_all_galleries);
      const tabEntries = hasCategories
        ? [
            ...(showAll ? [{ id: "all", title: settings.all_galleries_label || "All" }] : []),
            ...categories,
          ]
        : [];
      const initialCat = tabEntries[0]?.id ?? "all";
      const [selectedCategory, setSelectedCategory] = useState<string>(initialCat);
      const [activeIdx, setActiveIdx] = useState<number | null>(null);
      const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
      const lastTriggerRef = useRef<HTMLButtonElement | null>(null);

      const visibleItems =
        !hasCategories || selectedCategory === "all"
          ? settings.gallery
          : settings.gallery.filter((item) => item.tags?.includes(selectedCategory));

      const desktopCols = Math.min(Math.max(settings.columns ?? 4, 1), 6);
      const tabletCols = Math.min(
        Math.max(settings.columns_tablet ?? Math.min(desktopCols, 2), 1),
        6,
      );
      const mobileCols = Math.min(Math.max(settings.columns_mobile ?? 1, 1), 3);

      const isMasonry = settings.gallery_layout === "masonry";
      const [viewport, setViewport] = useState<"desktop" | "tablet" | "mobile">("desktop");
      useEffect(() => {
        if (!isMasonry || typeof window === "undefined") return;
        const update = () => {
          const w = window.innerWidth;
          setViewport(w <= 767 ? "mobile" : w <= 1024 ? "tablet" : "desktop");
        };
        update();
        window.addEventListener("resize", update, { passive: true });
        return () => window.removeEventListener("resize", update);
      }, [isMasonry]);

      const mobileGridClass =
        mobileCols === 1 ? "grid-cols-1" : mobileCols === 2 ? "grid-cols-2" : "grid-cols-3";
      const tabletGridClass =
        tabletCols === 1
          ? "e-tablet:grid-cols-1"
          : tabletCols === 2
            ? "e-tablet:grid-cols-2"
            : tabletCols === 3
              ? "e-tablet:grid-cols-3"
              : tabletCols === 4
                ? "e-tablet:grid-cols-4"
                : tabletCols === 5
                  ? "e-tablet:grid-cols-5"
                  : "e-tablet:grid-cols-6";
      const desktopGridClass =
        desktopCols === 1
          ? "e-desktop:grid-cols-1"
          : desktopCols === 2
            ? "e-desktop:grid-cols-2"
            : desktopCols === 3
              ? "e-desktop:grid-cols-3"
              : desktopCols === 4
                ? "e-desktop:grid-cols-4"
                : desktopCols === 5
                  ? "e-desktop:grid-cols-5"
                  : "e-desktop:grid-cols-6";

      const aspectClass = getAspectClass(settings.aspect_ratio || "4:3");
      const gapValue =
        settings.gap?.size !== undefined ? `${settings.gap.size}${settings.gap.unit}` : undefined;
      const gapStyle = gapValue ? { gap: gapValue } : undefined;
      const activeMasonryCols =
        viewport === "mobile" ? mobileCols : viewport === "tablet" ? tabletCols : desktopCols;

      const masonryColumns = (() => {
        if (!isMasonry) return [];
        const cols: Array<
          Array<{
            item: (typeof visibleItems)[number];
            idx: number;
            resolved: NonNullable<ReturnType<typeof resolveSafeMedia>>;
          }>
        > = Array.from({ length: activeMasonryCols }, () => []);
        const heights = Array.from({ length: activeMasonryCols }, () => 0);
        visibleItems.forEach((item, idx) => {
          if (!item.url) return;
          const resolved = resolveSafeMedia(context, item.url, item.alt ?? "");
          if (!resolved) return;
          let targetCol = 0;
          for (let c = 1; c < activeMasonryCols; c++) {
            if ((heights[c] ?? 0) < (heights[targetCol] ?? 0)) targetCol = c;
          }
          const w = item.width ?? resolved.width ?? 400;
          const h = item.height ?? resolved.height ?? 300;
          cols[targetCol]?.push({ item, idx, resolved });
          heights[targetCol] = (heights[targetCol] ?? 0) + (w > 0 ? h / w : 0.75);
        });
        return cols;
      })();

      const activeItem = activeIdx !== null ? visibleItems[activeIdx] : undefined;
      const activeResolved = activeItem?.url
        ? resolveSafeMedia(context, activeItem.url, activeItem.alt ?? "")
        : null;

      useEffect(() => {
        if (activeIdx === null || typeof window === "undefined") return;
        const onKeyDown = (event: KeyboardEvent) => {
          if (event.key === "ArrowLeft" && visibleItems.length > 1) {
            event.preventDefault();
            setActiveIdx((prev) =>
              prev === null ? null : (prev - 1 + visibleItems.length) % visibleItems.length,
            );
          } else if (event.key === "ArrowRight" && visibleItems.length > 1) {
            event.preventDefault();
            setActiveIdx((prev) => (prev === null ? null : (prev + 1) % visibleItems.length));
          } else if (event.key === "Escape" && !ui.Dialog) {
            event.preventDefault();
            setActiveIdx(null);
            lastTriggerRef.current?.focus();
          }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
      }, [activeIdx, visibleItems.length]);

      const handleTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
        if (tabEntries.length <= 1) return;
        let nextIdx: number | null = null;
        if (event.key === "ArrowRight") nextIdx = (idx + 1) % tabEntries.length;
        else if (event.key === "ArrowLeft")
          nextIdx = (idx - 1 + tabEntries.length) % tabEntries.length;
        else if (event.key === "Home") nextIdx = 0;
        else if (event.key === "End") nextIdx = tabEntries.length - 1;
        if (nextIdx !== null) {
          event.preventDefault();
          const nextTab = tabEntries[nextIdx];
          if (nextTab) {
            setSelectedCategory(nextTab.id);
            setActiveIdx(null);
            tabRefs.current[nextIdx]?.focus();
          }
        }
      };

      const closeLightbox = () => {
        setActiveIdx(null);
        if (!ui.Dialog) {
          requestAnimationFrame(() => lastTriggerRef.current?.focus());
        }
      };

      return (
        <div data-el-part="widget-container" className="w-full">
          {hasCategories ? (
            <div
              role="tablist"
              aria-label="Gallery filter"
              className="elementor-gallery__titles-container mb-5 flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5"
            >
              {tabEntries.map((cat, tabIdx) => {
                const isSelected = selectedCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    ref={(node) => {
                      tabRefs.current[tabIdx] = node;
                    }}
                    id={`${galleryId}-tab-${cat.id}`}
                    type="button"
                    role="tab"
                    tabIndex={isSelected ? 0 : -1}
                    aria-selected={isSelected}
                    aria-controls={`${galleryId}-panel`}
                    onKeyDown={(e) => handleTabKeyDown(e, tabIdx)}
                    onClick={() => {
                      setSelectedCategory(cat.id);
                      setActiveIdx(null);
                    }}
                    className={`elementor-gallery-title cursor-pointer border-0 border-b-2 bg-transparent px-2 py-1.5 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${
                      isSelected
                        ? "elementor-item-active border-[var(--galleries-pointer-bg-color-active,var(--e-global-color-accent,#2563eb))] text-[var(--gallery-title-color-active,var(--e-global-color-primary,#000000))]"
                        : "border-transparent text-[var(--galleries-title-color-normal,var(--e-global-color-text,#444444))] hover:text-[var(--galleries-title-color-hover,var(--e-global-color-accent,#2563eb))]"
                    }`}
                  >
                    {cat.title}
                  </button>
                );
              })}
            </div>
          ) : null}
          <div
            id={`${galleryId}-panel`}
            role={hasCategories ? "tabpanel" : undefined}
            aria-labelledby={hasCategories ? `${galleryId}-tab-${selectedCategory}` : undefined}
            className={
              isMasonry
                ? "flex items-start gap-2"
                : `grid gap-3 ${mobileGridClass} ${tabletGridClass} ${desktopGridClass}`
            }
            style={gapStyle}
          >
            {isMasonry
              ? masonryColumns.map((col, colIdx) => (
                  <div key={colIdx} className="flex min-w-0 flex-1 flex-col gap-2" style={gapStyle}>
                    {col.map(({ item, idx, resolved }) => (
                      <button
                        key={`${item.url}-${idx}`}
                        type="button"
                        onClick={(e) => {
                          lastTriggerRef.current = e.currentTarget;
                          setActiveIdx(idx);
                        }}
                        className="group relative block w-full cursor-pointer overflow-hidden border-0 bg-neutral-100 p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                      >
                        <img
                          src={resolved.src}
                          srcSet={resolved.srcSet}
                          sizes={
                            mobileCols >= 2
                              ? "(max-width: 767px) 50vw, (max-width: 1024px) 33vw, 380px"
                              : "(max-width: 767px) 92vw, (max-width: 1024px) 33vw, 380px"
                          }
                          alt={item.alt || resolved.alt || `Gallery photo ${idx + 1}`}
                          width={item.width ?? resolved.width ?? 400}
                          height={item.height ?? resolved.height ?? 300}
                          loading="lazy"
                          decoding="async"
                          className="block h-auto w-full transition-transform duration-300 group-hover:scale-105"
                        />
                      </button>
                    ))}
                  </div>
                ))
              : visibleItems.map((item, idx) => {
                  if (!item.url) return null;
                  const resolved = resolveSafeMedia(context, item.url, item.alt ?? "");
                  if (!resolved) return null;
                  return (
                    <button
                      key={`${item.url}-${idx}`}
                      type="button"
                      onClick={(e) => {
                        lastTriggerRef.current = e.currentTarget;
                        setActiveIdx(idx);
                      }}
                      className={`group relative ${aspectClass} w-full cursor-pointer overflow-hidden border-0 bg-neutral-100 p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2`}
                    >
                      <img
                        src={resolved.src}
                        srcSet={resolved.srcSet}
                        sizes={
                          mobileCols >= 2
                            ? "(max-width: 767px) 50vw, (max-width: 1024px) 33vw, 380px"
                            : "(max-width: 767px) 92vw, (max-width: 1024px) 33vw, 380px"
                        }
                        alt={item.alt || resolved.alt || `Gallery photo ${idx + 1}`}
                        width={item.width ?? resolved.width ?? 400}
                        height={item.height ?? resolved.height ?? 300}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    </button>
                  );
                })}
          </div>
          {ui.Dialog ? (
            <ui.Dialog
              open={Boolean(activeItem && activeResolved && activeIdx !== null)}
              onOpenChange={(open) => {
                if (!open) setActiveIdx(null);
              }}
              onCloseAutoFocus={(event) => {
                if (lastTriggerRef.current) {
                  event.preventDefault();
                  lastTriggerRef.current.focus();
                }
              }}
              title={
                activeItem && activeIdx !== null
                  ? activeItem.alt || `Gallery photo ${activeIdx + 1} of ${visibleItems.length}`
                  : "Gallery photo"
              }
            >
              {activeItem && activeResolved && activeIdx !== null ? (
                <div className="space-y-3">
                  <img
                    src={activeResolved.src}
                    alt={activeItem.alt || activeResolved.alt || ""}
                    className="max-h-[75vh] w-full object-contain"
                  />
                  {visibleItems.length > 1 ? (
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        aria-label="Previous photo"
                        onClick={() =>
                          setActiveIdx((activeIdx - 1 + visibleItems.length) % visibleItems.length)
                        }
                        className="inline-flex min-h-[44px] cursor-pointer items-center gap-1 border border-border bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                      >
                        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                        Previous
                      </button>
                      <span aria-live="polite" className="text-sm text-muted-foreground">
                        {activeIdx + 1} / {visibleItems.length}
                      </span>
                      <button
                        type="button"
                        aria-label="Next photo"
                        onClick={() => setActiveIdx((activeIdx + 1) % visibleItems.length)}
                        className="inline-flex min-h-[44px] cursor-pointer items-center gap-1 border border-border bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                      >
                        Next
                        <ChevronRight className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </ui.Dialog>
          ) : activeItem && activeResolved && activeIdx !== null ? (
            <div
              role="dialog"
              aria-modal="true"
              aria-label={activeItem.alt || "Gallery image"}
              className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/80 p-4"
              onClick={closeLightbox}
            >
              <div
                className="relative max-h-[90vh] max-w-4xl bg-white p-2"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  aria-label="Close"
                  onClick={closeLightbox}
                  className="absolute right-2 top-2 inline-flex h-11 w-11 items-center justify-center bg-white/90 text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
                <img
                  src={activeResolved.src}
                  alt={activeItem.alt || activeResolved.alt || ""}
                  className="max-h-[80vh] w-full object-contain"
                />
              </div>
            </div>
          ) : null}
        </div>
      );
    },

    "post-info": ({ settings, context }) => (
      <dl data-el-part="widget-container" className="flex flex-wrap gap-4 text-sm text-neutral-600">
        {settings.icon_list.map((item, idx) => (
          <div key={idx} className="inline-flex items-center gap-1.5">
            <dt className="sr-only">{item.type ?? "Info"}</dt>
            <dd className="m-0">
              {item.url ? renderLink(context, { href: item.url, children: item.text }) : item.text}
            </dd>
          </div>
        ))}
      </dl>
    ),

    "wp-widget-archives": ({ element, settings, context }) => {
      if (settings.items.length === 0 && element.rawHtml) {
        const cleanHtml = sanitizeElementorHtml(element.rawHtml, {
          resolveHref: context.resolveHref,
          resolveImageSrc: (src) => context.resolveMedia?.(src).src ?? src,
        });
        return (
          <div
            data-el-part="widget-container"
            className="space-y-2"
            // biome-ignore lint/security/noDangerouslySetInnerHtml: sanitized via htmlparser2 allowlist serializer
            dangerouslySetInnerHTML={{ __html: cleanHtml }}
          />
        );
      }
      return (
        <div data-el-part="widget-container" className="space-y-2">
          {settings.title ? <h3 className="text-lg font-medium">{settings.title}</h3> : null}
          <ul className="m-0 list-disc pl-5">
            {settings.items.map((item, idx) => (
              <li key={idx}>{renderLink(context, { href: item.url, children: item.label })}</li>
            ))}
          </ul>
        </div>
      );
    },

    "theme-post-featured-image": ({ settings, context }) => {
      const isTemplate =
        context.document.docType === "single-page" || context.document.docType === "single-post";
      const url = isTemplate
        ? context.document.seo.ogImage || settings.image?.url
        : settings.image?.url || context.document.seo.ogImage;
      if (!url) return null;
      const resolved = resolveSafeMedia(context, url, context.document.title);
      if (!resolved) return null;
      return (
        <div data-el-part="widget-container">
          <img
            src={resolved.src}
            srcSet={resolved.srcSet}
            sizes="(max-width: 767px) 100vw, 900px"
            alt={settings.image?.alt || resolved.alt || context.document.title}
            width={resolved.width}
            height={resolved.height}
            loading="lazy"
            decoding="async"
            className="w-full h-auto"
          />
        </div>
      );
    },

    "table-of-contents": ({ settings }) => {
      const [scanned, setScanned] = useState<Array<{ id: string; text: string; level: number }>>(
        settings.headings,
      );

      useEffect(() => {
        if (settings.headings.length > 0 || typeof document === "undefined") return;
        const nodes = [...document.querySelectorAll("main h2, main h3, main h4")];
        const items: Array<{ id: string; text: string; level: number }> = [];
        nodes.forEach((node, idx) => {
          const text = node.textContent?.trim() ?? "";
          if (!text) return;
          if (!node.id) {
            node.id = `toc-heading-${idx + 1}`;
          }
          items.push({
            id: node.id,
            text,
            level: Number.parseInt(node.tagName.slice(1), 10) || 2,
          });
        });
        if (items.length > 0) setScanned(items);
      }, [settings.headings]);

      if (scanned.length === 0) return null;
      return (
        <nav
          data-el-part="widget-container"
          aria-label={settings.title}
          className="border border-neutral-200 p-4"
        >
          <p className="mb-2 font-medium">{settings.title}</p>
          <ul className="m-0 list-disc space-y-1 pl-5 text-sm">
            {scanned.map((h) => (
              <li key={h.id}>
                <a href={`#${h.id}`}>{h.text}</a>
              </li>
            ))}
          </ul>
        </nav>
      );
    },

    "post-navigation": ({ settings, context }) => (
      <nav
        data-el-part="widget-container"
        aria-label="Post Navigation"
        className="flex justify-between gap-4 border-t border-neutral-200 pt-6"
      >
        <div>
          {settings.prev
            ? renderLink(context, {
                href: settings.prev.url,
                children: `← ${settings.prev.title}`,
              })
            : null}
        </div>
        <div>
          {settings.next
            ? renderLink(context, {
                href: settings.next.url,
                children: `${settings.next.title} →`,
              })
            : null}
        </div>
      </nav>
    ),

    "post-comments": ({ settings }) => (
      <div data-el-part="widget-container" className="text-sm text-neutral-500">
        {settings.closedMessage ?? null}
      </div>
    ),

    html: ({ element, settings, context }) => {
      // Allow host apps to provide a typed interactive override for custom HTML widgets
      const slotOverride = context.customSlots?.[`html:${element.id}`];
      if (slotOverride) {
        return <div data-el-part="widget-container">{slotOverride}</div>;
      }
      const cleanHtml = sanitizeElementorHtml(settings.html, {
        resolveHref: context.resolveHref,
        resolveImageSrc: (src) => context.resolveMedia?.(src).src ?? src,
      });
      return (
        <div
          data-el-part="widget-container"
          // biome-ignore lint/security/noDangerouslySetInnerHtml: sanitized via htmlparser2 allowlist serializer
          dangerouslySetInnerHTML={{ __html: cleanHtml }}
        />
      );
    },

    form: ({ element, settings, context }) => {
      const formInstanceId = useId();
      const formId = settings.form_id || element.id;
      const [values, setValues] = useState<Record<string, string | boolean>>({});
      const [honeypot, setHoneypot] = useState("");
      const [formToken, setFormToken] = useState<string | undefined>(undefined);
      const [submitting, setSubmitting] = useState(false);
      const [status, setStatus] = useState<{ type: "idle" | "success" | "error"; text?: string }>({
        type: "idle",
      });
      const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

      const tokenIssuedAtRef = useRef(0);
      const refreshFormToken = () => {
        if (!context.getFormToken) return;
        void context
          .getFormToken(formId)
          .then((tok) => {
            if (tok) {
              setFormToken(tok);
              tokenIssuedAtRef.current = Date.now();
            }
          })
          .catch(() => {});
      };

      useEffect(() => {
        let active = true;
        if (context.getFormToken) {
          void context
            .getFormToken(formId)
            .then((tok) => {
              if (active && tok) {
                setFormToken(tok);
                tokenIssuedAtRef.current = Date.now();
              }
            })
            .catch(() => {});
        }
        return () => {
          active = false;
        };
      }, [context.getFormToken, formId]);

      const ensureFreshTokenOnFocus = () => {
        // Refresh if initial token fetch failed or token is older than 105 minutes (before 2h TTL)
        if (!formToken || Date.now() - tokenIssuedAtRef.current > 105 * 60 * 1000) {
          refreshFormToken();
        }
      };

      const InputComp = ui.Input;
      const TextareaComp = ui.Textarea;
      const CheckboxComp = ui.Checkbox;
      const LabelComp = ui.Label;
      const ButtonComp = ui.Button;

      const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!context.onFormSubmit) {
          setStatus({ type: "error", text: "Form submission handler is not configured." });
          return;
        }
        setSubmitting(true);
        setFieldErrors({});
        setStatus({ type: "idle" });
        try {
          const res = await context.onFormSubmit({
            formId,
            formName: settings.form_name,
            values,
            honeypot,
            formToken,
            sourcePath: context.pathname,
          });
          if (res.ok) {
            setStatus({
              type: "success",
              text: res.message ?? "Thank you! Your submission has been received.",
            });
            setValues({});
            if (res.redirectTo && typeof window !== "undefined") {
              const safeRedirect = normalizeAndValidateUrl(res.redirectTo, {
                allowMailTelHash: false,
              });
              if (safeRedirect.startsWith("/")) {
                window.location.assign(safeRedirect);
              }
            }
          } else {
            if (res.fieldErrors) setFieldErrors(res.fieldErrors);
            if (
              !formToken ||
              /expired|refresh|token|session|signature|timestamp/i.test(res.message ?? "")
            ) {
              refreshFormToken();
            }
            setStatus({
              type: "error",
              text: res.message ?? "Please check the highlighted fields and try again.",
            });
          }
        } catch {
          if (!formToken) refreshFormToken();
          setStatus({
            type: "error",
            text: "Something went wrong. Please try again or call us directly.",
          });
        } finally {
          setSubmitting(false);
        }
      };

      return (
        <form
          data-el-part="widget-container"
          onSubmit={handleSubmit}
          onFocus={ensureFreshTokenOnFocus}
          className="elementor-form space-y-4 text-left"
          noValidate
        >
          {/* Off-screen honeypot field (never type="hidden") */}
          <div className="sr-only" aria-hidden="true">
            <label htmlFor={`${formInstanceId}-website-url`}>Website URL</label>
            <input
              id={`${formInstanceId}-website-url`}
              name="website_url"
              type="text"
              tabIndex={-1}
              autoComplete="new-password"
              value={honeypot}
              onChange={(e) => setHoneypot(e.target.value)}
            />
          </div>

          <div className="elementor-form-fields-wrapper flex flex-col">
            {settings.form_fields.map((field, idx) => {
              const key = field.custom_id || field._id || `field_${idx}`;
              const inputId = `${formInstanceId}-${key}`;
              const err = fieldErrors[key];

              if (field.field_type === "hidden") {
                return (
                  <input
                    key={key}
                    type="hidden"
                    name={key}
                    value={String(values[key] ?? field.placeholder ?? "")}
                  />
                );
              }

              if (field.field_type === "checkbox") {
                const checked = Boolean(values[key]);
                const checkboxText = (field.field_label || field.placeholder || "").trim();
                const errId = `${inputId}-error`;
                return (
                  <div key={key} className="elementor-field-group space-y-1">
                    <div className="flex min-h-[44px] items-center gap-2.5 py-1">
                      {CheckboxComp ? (
                        <CheckboxComp
                          id={inputId}
                          name={key}
                          checked={checked}
                          aria-required={field.required || undefined}
                          aria-invalid={err ? true : undefined}
                          aria-describedby={err ? errId : undefined}
                          onCheckedChange={(v) => setValues((prev) => ({ ...prev, [key]: v }))}
                        />
                      ) : (
                        <input
                          id={inputId}
                          name={key}
                          type="checkbox"
                          required={field.required}
                          aria-required={field.required || undefined}
                          aria-invalid={err ? true : undefined}
                          aria-describedby={err ? errId : undefined}
                          checked={checked}
                          onChange={(e) =>
                            setValues((prev) => ({ ...prev, [key]: e.target.checked }))
                          }
                          className="h-5 w-5 rounded-none border border-neutral-400 accent-neutral-900"
                        />
                      )}
                      {LabelComp ? (
                        <LabelComp
                          htmlFor={inputId}
                          className="cursor-pointer py-2 text-base font-normal text-[var(--e-global-color-text,#444444)]"
                        >
                          {checkboxText}
                        </LabelComp>
                      ) : (
                        <label
                          htmlFor={inputId}
                          className="cursor-pointer py-2 text-base text-[var(--e-global-color-text,#444444)]"
                        >
                          {checkboxText}
                        </label>
                      )}
                    </div>
                    {err ? (
                      <p id={errId} className="text-sm text-red-600">
                        {err}
                      </p>
                    ) : null}
                  </div>
                );
              }

              const fieldOptions: string[] = (
                Array.isArray(field.field_options)
                  ? field.field_options
                  : (field.field_options ?? "").split("\n")
              )
                .map((o) => o.trim())
                .filter(Boolean);

              const errId = `${inputId}-error`;

              if (field.field_type === "radio") {
                return (
                  <fieldset key={key} className="elementor-field-group space-y-1 border-0 p-0">
                    {field.field_label ? (
                      <legend className="mb-1 block text-sm font-medium text-neutral-700">
                        {field.field_label}
                        {field.required ? " *" : ""}
                      </legend>
                    ) : null}
                    <div className="flex flex-wrap gap-3">
                      {fieldOptions.map((opt) => (
                        <label
                          key={opt}
                          className="inline-flex min-h-[44px] items-center gap-2 text-base"
                        >
                          <input
                            type="radio"
                            name={key}
                            value={opt}
                            required={field.required}
                            aria-invalid={err ? true : undefined}
                            aria-describedby={err ? errId : undefined}
                            checked={String(values[key] ?? "") === opt}
                            onChange={(e) =>
                              setValues((prev) => ({ ...prev, [key]: e.target.value }))
                            }
                          />
                          <span>{opt}</span>
                        </label>
                      ))}
                    </div>
                    {err ? (
                      <p id={errId} className="text-sm text-red-600">
                        {err}
                      </p>
                    ) : null}
                  </fieldset>
                );
              }

              const labelEl = LabelComp ? (
                <LabelComp
                  htmlFor={inputId}
                  className="mb-1 block text-sm font-medium text-neutral-700"
                >
                  {field.field_label}
                  {field.required ? " *" : ""}
                </LabelComp>
              ) : (
                <label
                  htmlFor={inputId}
                  className="mb-1 block text-sm font-medium text-neutral-700"
                >
                  {field.field_label}
                  {field.required ? " *" : ""}
                </label>
              );

              return (
                <div key={key} className="elementor-field-group space-y-1">
                  {field.field_label ? labelEl : null}
                  {field.field_type === "select" ? (
                    <select
                      id={inputId}
                      name={key}
                      required={field.required}
                      aria-required={field.required || undefined}
                      aria-invalid={err ? true : undefined}
                      aria-describedby={err ? errId : undefined}
                      value={String(values[key] ?? "")}
                      onChange={(e) => setValues((prev) => ({ ...prev, [key]: e.target.value }))}
                      className="elementor-field min-h-[44px] w-full rounded-none border border-neutral-300 bg-white px-3 py-2 text-base"
                    >
                      <option value="">{field.placeholder || "Select an option..."}</option>
                      {fieldOptions.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : field.field_type === "textarea" ? (
                    TextareaComp ? (
                      <TextareaComp
                        id={inputId}
                        name={key}
                        required={field.required}
                        aria-required={field.required || undefined}
                        aria-invalid={err ? true : undefined}
                        aria-describedby={err ? errId : undefined}
                        placeholder={field.placeholder}
                        rows={4}
                        value={String(values[key] ?? "")}
                        onChange={(e) => setValues((prev) => ({ ...prev, [key]: e.target.value }))}
                        className="elementor-field min-h-[84px] w-full rounded-none border border-neutral-300 bg-white px-3 py-2 text-base"
                      />
                    ) : (
                      <textarea
                        id={inputId}
                        name={key}
                        required={field.required}
                        aria-required={field.required || undefined}
                        aria-invalid={err ? true : undefined}
                        aria-describedby={err ? errId : undefined}
                        placeholder={field.placeholder}
                        rows={4}
                        value={String(values[key] ?? "")}
                        onChange={(e) => setValues((prev) => ({ ...prev, [key]: e.target.value }))}
                        className="elementor-field min-h-[84px] w-full rounded-none border border-neutral-300 bg-white px-3 py-2 text-base"
                      />
                    )
                  ) : InputComp ? (
                    <InputComp
                      id={inputId}
                      name={key}
                      type={field.field_type}
                      required={field.required}
                      aria-required={field.required || undefined}
                      aria-invalid={err ? true : undefined}
                      aria-describedby={err ? errId : undefined}
                      placeholder={field.placeholder}
                      value={String(values[key] ?? "")}
                      onChange={(e) => setValues((prev) => ({ ...prev, [key]: e.target.value }))}
                      className="elementor-field min-h-[44px] w-full rounded-none border border-neutral-300 bg-white px-3 py-2 text-base"
                    />
                  ) : (
                    <input
                      id={inputId}
                      name={key}
                      type={field.field_type}
                      required={field.required}
                      aria-required={field.required || undefined}
                      aria-invalid={err ? true : undefined}
                      aria-describedby={err ? errId : undefined}
                      placeholder={field.placeholder}
                      value={String(values[key] ?? "")}
                      onChange={(e) => setValues((prev) => ({ ...prev, [key]: e.target.value }))}
                      className="elementor-field min-h-[44px] w-full rounded-none border border-neutral-300 bg-white px-3 py-2 text-base"
                    />
                  )}
                  {err ? (
                    <p id={errId} className="text-sm text-red-600">
                      {err}
                    </p>
                  ) : null}
                </div>
              );
            })}

            {status.type === "error" && status.text ? (
              <div className="elementor-field-group">
                <p
                  role="alert"
                  className="border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
                >
                  {status.text}
                </p>
              </div>
            ) : null}
            {status.type === "success" && status.text ? (
              <div className="elementor-field-group">
                <p
                  role="status"
                  className="flex items-center gap-2 border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800"
                >
                  <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {status.text}
                </p>
              </div>
            ) : null}

            {(() => {
              const btnAlignEnd = element.cssClasses.includes("elementor-button-align-end");
              const btnAlignStart = element.cssClasses.includes("elementor-button-align-start");
              const btnAlignCenter = element.cssClasses.includes("elementor-button-align-center");
              const hasCompactAlign = btnAlignEnd || btnAlignStart || btnAlignCenter;
              const alignWrapClass = btnAlignEnd
                ? "flex justify-end"
                : btnAlignCenter
                  ? "flex justify-center"
                  : btnAlignStart
                    ? "flex justify-start"
                    : "";
              const submitIconName =
                typeof settings.selected_button_icon?.value === "string"
                  ? settings.selected_button_icon.value
                  : undefined;
              const submitWidthClass = hasCompactAlign ? "w-auto px-8" : "w-full px-6";
              const submitContent = (
                <span className="elementor-button-content-wrapper inline-flex items-center justify-center gap-2">
                  {submitIconName ? renderNamedIcon(submitIconName, "h-[1em] w-[1em]") : null}
                  <span className="elementor-button-text">
                    {submitting ? "Sending..." : settings.button_text}
                  </span>
                </span>
              );
              return (
                <div
                  className={`elementor-field-group elementor-field-type-submit ${alignWrapClass}`.trim()}
                >
                  {ButtonComp ? (
                    <ButtonComp
                      type="submit"
                      disabled={submitting}
                      className={`elementor-button min-h-[44px] ${submitWidthClass} rounded-[var(--e-kit-btn-radius,0px)] bg-[var(--e-kit-btn-bg,var(--e-global-color-accent,#2563eb))] py-3 text-base font-medium text-[var(--e-kit-btn-color,#171717)] hover:bg-[var(--e-kit-btn-bg-hover,var(--e-global-color-accent,#1d4ed8))]`}
                    >
                      {submitContent}
                    </ButtonComp>
                  ) : (
                    <button
                      type="submit"
                      disabled={submitting}
                      className={`elementor-button min-h-[44px] ${submitWidthClass} cursor-pointer rounded-[var(--e-kit-btn-radius,0px)] border-0 bg-[var(--e-kit-btn-bg,var(--e-global-color-accent,#2563eb))] py-3 text-base font-medium text-[var(--e-kit-btn-color,#171717)] hover:bg-[var(--e-kit-btn-bg-hover,var(--e-global-color-accent,#1d4ed8))] disabled:opacity-60`}
                    >
                      {submitContent}
                    </button>
                  )}
                </div>
              );
            })()}
          </div>
        </form>
      );
    },

    "author-box": ({ settings, context }) => {
      const cleanBio = sanitizeElementorHtml(settings.author_bio, {
        resolveHref: context.resolveHref,
        resolveImageSrc: (src) => context.resolveMedia?.(src).src ?? src,
      });
      const CardComp = ui.Card;
      const avatar = settings.author_avatar?.url
        ? resolveSafeMedia(context, settings.author_avatar.url, settings.author_name)
        : null;
      const body = (
        <div className="flex items-start gap-4 p-4">
          {avatar?.src ? (
            <img
              src={avatar.src}
              alt={settings.author_name}
              width={64}
              height={64}
              loading="lazy"
              decoding="async"
              className="h-16 w-16 rounded-full object-cover"
            />
          ) : null}
          <div>
            <h3 className="text-lg font-medium">{settings.author_name}</h3>
            {cleanBio ? (
              <div
                className="mt-1 text-sm text-neutral-600"
                // biome-ignore lint/security/noDangerouslySetInnerHtml: sanitized via htmlparser2 allowlist serializer
                dangerouslySetInnerHTML={{ __html: cleanBio }}
              />
            ) : null}
          </div>
        </div>
      );
      return CardComp ? (
        <CardComp>{body}</CardComp>
      ) : (
        <div className="border border-neutral-200">{body}</div>
      );
    },

    // --- 10 Standard Reusable Elementor Widgets ---
    divider: ({ settings }) =>
      ui.Separator ? (
        <ui.Separator className="my-4" />
      ) : (
        <hr
          className="my-4 border-t"
          style={{
            borderColor: settings.color || "#E8E8E8",
            borderTopWidth: settings.weight?.size
              ? `${settings.weight.size}${settings.weight.unit}`
              : "1px",
          }}
        />
      ),

    "image-box": ({ settings, context }) => {
      const Tag = settings.title_size ?? "h3";
      const resolved = settings.image?.url
        ? resolveSafeMedia(context, settings.image.url, settings.image.alt ?? "")
        : null;
      const cleanDesc = sanitizeElementorHtml(settings.description_text, {
        resolveHref: context.resolveHref,
        resolveImageSrc: (src) => context.resolveMedia?.(src).src ?? src,
      });
      const CardComp = ui.Card;
      const content = (
        <div className="space-y-3 p-4 text-center">
          {resolved ? (
            <img
              src={resolved.src}
              srcSet={resolved.srcSet}
              sizes={resolved.sizes ?? "(max-width: 767px) 100vw, 400px"}
              alt={settings.image?.alt || settings.title_text}
              width={resolved.width}
              height={resolved.height}
              loading="lazy"
              decoding="async"
              className="mx-auto max-w-full h-auto"
            />
          ) : null}
          {settings.title_text ? <Tag className="font-medium">{settings.title_text}</Tag> : null}
          {cleanDesc ? (
            <div
              className="text-sm text-neutral-600"
              // biome-ignore lint/security/noDangerouslySetInnerHtml: sanitized via htmlparser2 allowlist serializer
              dangerouslySetInnerHTML={{ __html: cleanDesc }}
            />
          ) : null}
        </div>
      );
      return CardComp ? <CardComp>{content}</CardComp> : <div>{content}</div>;
    },

    testimonial: ({ settings, context }) => {
      const cleanQuote = sanitizeElementorHtml(settings.testimonial_content, {
        resolveHref: context.resolveHref,
        resolveImageSrc: (src) => context.resolveMedia?.(src).src ?? src,
      });
      const testimonialAvatar = settings.testimonial_image?.url
        ? resolveSafeMedia(context, settings.testimonial_image.url, settings.testimonial_name)
        : null;
      const CardComp = ui.Card;
      const content = (
        <blockquote className="space-y-3 p-6">
          <div
            className="italic text-neutral-700"
            // biome-ignore lint/security/noDangerouslySetInnerHtml: sanitized via htmlparser2 allowlist serializer
            dangerouslySetInnerHTML={{ __html: cleanQuote }}
          />
          <footer className="flex items-center gap-3">
            {testimonialAvatar?.src ? (
              <img
                src={testimonialAvatar.src}
                alt={settings.testimonial_name}
                width={48}
                height={48}
                loading="lazy"
                decoding="async"
                className="h-12 w-12 rounded-full object-cover"
              />
            ) : null}
            <div>
              <div className="font-medium text-neutral-900">{settings.testimonial_name}</div>
              {settings.testimonial_job ? (
                <div className="text-sm text-neutral-500">{settings.testimonial_job}</div>
              ) : null}
            </div>
          </footer>
        </blockquote>
      );
      return CardComp ? (
        <CardComp>{content}</CardComp>
      ) : (
        <div className="border border-neutral-200">{content}</div>
      );
    },

    counter: ({ settings }) => (
      <div data-el-part="widget-container" className="text-center">
        <div className="text-4xl font-semibold text-[var(--e-global-color-primary,#000000)]">
          {settings.prefix}
          {settings.ending_number}
          {settings.suffix}
        </div>
        {settings.title ? (
          <div className="mt-1 text-base text-neutral-600">{settings.title}</div>
        ) : null}
      </div>
    ),

    accordion: ({ settings, context }) => {
      const items = settings.tabs.map((tab, idx) => ({
        id: tab._id || `acc-${idx}`,
        title: tab.tab_title,
        content: (
          <div
            // biome-ignore lint/security/noDangerouslySetInnerHtml: sanitized via htmlparser2 allowlist serializer
            dangerouslySetInnerHTML={{
              __html: sanitizeElementorHtml(tab.tab_content, {
                resolveHref: context.resolveHref,
                resolveImageSrc: (src) => context.resolveMedia?.(src).src ?? src,
              }),
            }}
          />
        ),
      }));
      if (ui.Accordion) {
        return <ui.Accordion items={items} />;
      }
      return (
        <div className="divide-y divide-neutral-200 border border-neutral-200">
          {items.map((item) => (
            <details key={item.id} className="p-4">
              <summary className="cursor-pointer font-medium">{item.title}</summary>
              <div className="mt-2 text-neutral-700">{item.content}</div>
            </details>
          ))}
        </div>
      );
    },

    tabs: ({ settings, context }) => {
      const [active, setActive] = useState(0);
      const items = settings.tabs.map((tab, idx) => ({
        id: tab._id || `tab-${idx}`,
        title: tab.tab_title,
        content: (
          <div
            // biome-ignore lint/security/noDangerouslySetInnerHtml: sanitized via htmlparser2 allowlist serializer
            dangerouslySetInnerHTML={{
              __html: sanitizeElementorHtml(tab.tab_content, {
                resolveHref: context.resolveHref,
                resolveImageSrc: (src) => context.resolveMedia?.(src).src ?? src,
              }),
            }}
          />
        ),
      }));
      if (ui.Tabs) {
        return <ui.Tabs items={items} />;
      }
      const current = items[active];
      return (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2 border-b border-neutral-200">
            {items.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActive(idx)}
                className={`min-h-[44px] border-b-2 px-4 py-2 text-sm font-medium ${
                  idx === active
                    ? "border-[var(--e-global-color-accent,#2563eb)] text-[var(--e-global-color-accent,#2563eb)]"
                    : "border-transparent text-neutral-600"
                }`}
              >
                {item.title}
              </button>
            ))}
          </div>
          {current ? <div className="p-2">{current.content}</div> : null}
        </div>
      );
    },

    google_maps: ({ settings }) => {
      const safeEmbed = isAllowedGoogleMapsEmbedUrl(settings.embed_url);
      const src = safeEmbed
        ? safeEmbed
        : settings.address
          ? `https://maps.google.com/maps?q=${encodeURIComponent(settings.address)}&t=m&z=${settings.zoom?.size ?? 12}&output=embed&iwloc=near`
          : "";
      if (!src) return null;
      const explicitHeight =
        settings.height?.size !== undefined && settings.height.unit !== "custom"
          ? `${settings.height.size}${settings.height.unit}`
          : undefined;
      return (
        <div data-el-part="widget-container" className="w-full overflow-hidden">
          <iframe
            title={settings.address || "Map"}
            src={src}
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
            className="h-[350px] w-full border-0"
            style={explicitHeight ? { height: explicitHeight } : undefined}
          />
        </div>
      );
    },

    "nested-carousel": ({ settings, renderChildren }) => {
      const slides = Children.toArray(renderChildren());
      const [activeIndex, setActiveIndex] = useState(0);
      const [paused, setPaused] = useState(false);
      const [viewport, setViewport] = useState<"desktop" | "tablet" | "mobile">("desktop");

      useEffect(() => {
        if (typeof window === "undefined") return;
        const update = () => {
          const w = window.innerWidth;
          setViewport(w <= 767 ? "mobile" : w <= 1024 ? "tablet" : "desktop");
        };
        update();
        window.addEventListener("resize", update, { passive: true });
        return () => window.removeEventListener("resize", update);
      }, []);

      const rawPerView =
        viewport === "mobile"
          ? (settings.slides_to_show_mobile ??
            settings.slides_to_show_tablet ??
            settings.slides_to_show ??
            1)
          : viewport === "tablet"
            ? (settings.slides_to_show_tablet ?? settings.slides_to_show ?? 1)
            : (settings.slides_to_show ?? 1);
      const perView = Math.max(1, Math.min(slides.length || 1, rawPerView));
      const maxStart = Math.max(0, slides.length - perView);
      const step = Math.max(1, settings.slides_to_scroll ?? 1);
      const isInfinite = settings.infinite !== false;
      const safeIndex = Math.min(activeIndex, maxStart);

      const handlePrev = () => {
        setActiveIndex((prev) => {
          const cur = Math.min(prev, maxStart);
          if (cur <= 0) return isInfinite ? maxStart : 0;
          return Math.max(0, cur - step);
        });
      };

      const handleNext = () => {
        setActiveIndex((prev) => {
          const cur = Math.min(prev, maxStart);
          if (cur >= maxStart) return isInfinite ? 0 : maxStart;
          return Math.min(maxStart, cur + step);
        });
      };

      useEffect(() => {
        if (
          !settings.autoplay ||
          slides.length <= perView ||
          paused ||
          typeof window === "undefined"
        ) {
          return;
        }
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        const speed =
          settings.autoplay_speed && settings.autoplay_speed >= 1000
            ? settings.autoplay_speed
            : 5000;
        const timer = globalThis.setInterval(() => {
          setActiveIndex((prev) => {
            const cur = Math.min(prev, maxStart);
            if (cur >= maxStart) return isInfinite ? 0 : maxStart;
            return Math.min(maxStart, cur + step);
          });
        }, speed);
        return () => globalThis.clearInterval(timer);
      }, [
        settings.autoplay,
        settings.autoplay_speed,
        slides.length,
        perView,
        paused,
        step,
        maxStart,
        isInfinite,
      ]);

      if (slides.length === 0) return null;

      const showArrows = settings.navigation === "arrows" || settings.navigation === "both";
      const showDots = settings.navigation === "dots" || settings.navigation === "both";
      const gapPx = perView > 1 ? (settings.image_spacing_custom?.size ?? 10) : 0;

      return (
        <div
          data-el-part="widget-container"
          className="e-n-carousel relative w-full overflow-hidden"
          onMouseEnter={() => {
            if (settings.pause_on_hover) setPaused(true);
          }}
          onMouseLeave={() => {
            if (settings.pause_on_hover) setPaused(false);
          }}
        >
          <div className="overflow-hidden">
            <div
              className="flex transition-transform duration-500 ease-out"
              style={{
                transform:
                  gapPx > 0
                    ? `translateX(calc(-${safeIndex} * (100% + ${gapPx}px) / ${perView}))`
                    : `translateX(-${(safeIndex * 100) / perView}%)`,
                gap: gapPx > 0 ? `${gapPx}px` : undefined,
              }}
            >
              {slides.map((slide, idx) => (
                <div
                  key={idx}
                  role="group"
                  aria-roledescription="slide"
                  aria-label={`${idx + 1} of ${slides.length}`}
                  className="min-w-0 shrink-0"
                  style={{
                    width:
                      gapPx > 0
                        ? `calc((100% - ${(perView - 1) * gapPx}px) / ${perView})`
                        : `${100 / perView}%`,
                  }}
                >
                  {slide}
                </div>
              ))}
            </div>
          </div>
          {showArrows && slides.length > perView ? (
            <>
              <button
                type="button"
                aria-label="Previous slide"
                disabled={!isInfinite && safeIndex <= 0}
                onClick={handlePrev}
                className="absolute left-1 top-1/2 z-10 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-white/80 text-neutral-900 shadow disabled:opacity-40"
              >
                <ChevronLeft className="h-5 w-5" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Next slide"
                disabled={!isInfinite && safeIndex >= maxStart}
                onClick={handleNext}
                className="absolute right-1 top-1/2 z-10 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-white/80 text-neutral-900 shadow disabled:opacity-40"
              >
                <ChevronRight className="h-5 w-5" aria-hidden="true" />
              </button>
            </>
          ) : null}
          {showDots && slides.length > perView ? (
            <div className="mt-2 flex items-center justify-center gap-2">
              {Array.from({ length: maxStart + 1 }).map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  aria-label={`Go to slide ${idx + 1}`}
                  aria-current={idx === safeIndex ? "true" : undefined}
                  onClick={() => setActiveIndex(idx)}
                  className={`h-2.5 w-2.5 rounded-full border-0 p-0 ${
                    idx === safeIndex
                      ? "bg-[var(--e-global-color-accent,#2563eb)]"
                      : "bg-neutral-300"
                  }`}
                />
              ))}
            </div>
          ) : null}
        </div>
      );
    },

    blockquote: ({ settings, context }) => {
      const cleanQuote = sanitizeElementorHtml(settings.blockquote_content, {
        resolveHref: context.resolveHref,
        resolveImageSrc: (src) => context.resolveMedia?.(src).src ?? src,
      });
      const alignClass = getAlignClass(settings.alignment);
      const skinClass =
        settings.blockquote_skin === "border"
          ? "border-l-4 border-[var(--e-global-color-accent,#2563eb)] pl-5"
          : settings.blockquote_skin === "boxed"
            ? "bg-neutral-100 p-6"
            : settings.blockquote_skin === "quotation"
              ? "elementor-blockquote--skin-quotation"
              : "";

      return (
        <div data-el-part="widget-container" className={`w-full ${alignClass}`}>
          <blockquote className={`elementor-blockquote m-0 ${skinClass}`.trim()}>
            <div
              className="elementor-blockquote__content leading-relaxed"
              // biome-ignore lint/security/noDangerouslySetInnerHtml: sanitized via htmlparser2 allowlist serializer
              dangerouslySetInnerHTML={{ __html: cleanQuote }}
            />
            {settings.author_name ? (
              <footer className="mt-3">
                <cite className="elementor-blockquote__author block not-italic font-semibold">
                  {settings.author_name}
                </cite>
              </footer>
            ) : null}
          </blockquote>
        </div>
      );
    },

    template: ({ settings, context }) => {
      if (
        typeof settings.template_id !== "number" ||
        settings.template_id <= 0 ||
        settings.template_id === context.document.postId ||
        !context.renderTemplate
      ) {
        return null;
      }
      return (
        <div data-el-part="widget-container" className="elementor-template w-full">
          {context.renderTemplate(settings.template_id, settings.template_type)}
        </div>
      );
    },
  };

  return registry;
}

/**
 * Merge a base widget registry with host-specific or third-party plugin widget overrides
 * (e.g., Dynamic.ooo `dce-*` widgets) without modifying the core package defaults.
 */
export function extendRegistry(base: WidgetRegistry, overrides: WidgetRegistry): WidgetRegistry {
  return { ...base, ...overrides };
}

export type { WidgetComponentProps };
