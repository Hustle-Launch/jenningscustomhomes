import type { ReactNode } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { UnknownWidgetFallback } from "../registry/fallback";
import type { ElementorRenderContext, WidgetRegistry } from "../registry/types";
import type {
  ElementorColumnElement,
  ElementorContainerElement,
  ElementorDocument,
  ElementorElement,
  ElementorSectionElement,
  ElementorWidgetElement,
} from "../schemas/document";
import { ElementorDocumentSchema } from "../schemas/document";
import type { ElementorKit } from "../schemas/kit";
import { ElementorKitSchema } from "../schemas/kit";
import {
  ElementorBoolSchema,
  ElementorNumberSchema,
  type ElementorShapeDivider,
} from "../schemas/primitives";
import { isKnownWidgetType, WidgetSchemas } from "../schemas/widgets";
import {
  buildDocumentScopedCss,
  getColumnClasses,
  getColumnWrapGapClass,
  getContainerClasses,
  getSectionClasses,
  getSectionContainerClasses,
  getVisibilityClasses,
} from "../styling/style-mapper";
import { buildKitRootVariablesCss } from "../styling/tokens";

function renderShapeDividerSvg(shape: ElementorShapeDivider, position: "top" | "bottom") {
  const type = shape.type.toLowerCase();

  let svgContent: ReactNode;
  const viewBox = "0 0 1000 100";

  if (type === "mountains") {
    svgContent = (
      <>
        <path
          className="elementor-shape-fill"
          opacity="0.33"
          d="M473,67.3c-203.9,88.3-263.1-34-320.3,0C66,119.1,0,59.7,0,59.7V0h1000v59.7 c0,0-62.1,26.1-94.9,29.3c-32.8,3.3-62.8-12.3-75.8-22.1C806,49.6,745.3,8.7,694.9,4.7S492.4,59,473,67.3z"
        />
        <path
          className="elementor-shape-fill"
          opacity="0.66"
          d="M734,67.3c-45.5,0-77.2-23.2-129.1-39.1c-28.6-8.7-150.3-10.1-254,39.1 s-91.7-34.4-149.2,0C115.7,118.3,0,39.8,0,39.8V0h1000v36.5c0,0-28.2-18.5-92.1-18.5C810.2,18.1,775.7,67.3,734,67.3z"
        />
        <path
          className="elementor-shape-fill"
          d="M766.1,28.9c-200-57.5-266,65.5-395.1,19.5C242,1.8,242,5.4,184.8,20.6C128,35.8,132.3,44.9,89.9,52.5C28.6,63.7,0,0,0,0 h1000c0,0-9.9,40.9-83.6,48.1S829.6,47,766.1,28.9z"
        />
      </>
    );
  } else if (type === "triangle-asymmetrical") {
    svgContent = <path className="elementor-shape-fill" d="M738,99l262-93V0H0v5.6L738,99z" />;
  } else {
    // Default / `tilt` divider (exact Elementor path)
    svgContent = <path className="elementor-shape-fill" d="M0,6V0h1000v100L0,6z" />;
  }

  return (
    <div
      data-el-part={`shape-${position}`}
      className={`elementor-shape elementor-shape-${position}`}
      data-shape={type}
      data-negative={shape.negative ? "true" : "false"}
      data-flip={shape.flip ? "true" : "false"}
      data-above-content={shape.above_content ? "true" : "false"}
      aria-hidden="true"
    >
      <svg xmlns="http://www.w3.org/2000/svg" viewBox={viewBox} preserveAspectRatio="none">
        {svgContent}
      </svg>
    </div>
  );
}

function matchesStickyBreakpoint(stickyOn?: Array<"desktop" | "tablet" | "mobile">): boolean {
  if (typeof window === "undefined") return false;
  const devices = stickyOn && stickyOn.length > 0 ? stickyOn : ["desktop", "tablet", "mobile"];
  const width = window.innerWidth;
  if (width <= 767) return devices.includes("mobile");
  if (width <= 1024) return devices.includes("tablet");
  return devices.includes("desktop");
}

function getStickySpacerClasses(stickyOn?: Array<"desktop" | "tablet" | "mobile">): string {
  const devices = stickyOn && stickyOn.length > 0 ? stickyOn : ["desktop", "tablet", "mobile"];
  if (devices.length === 3) return "block";
  const out: string[] = ["hidden"];
  if (devices.includes("desktop")) out.push("e-desktop:block");
  if (devices.includes("tablet")) out.push("e-tablet:block");
  if (devices.includes("mobile")) out.push("e-mobile:block");
  return out.join(" ");
}

function getStickyClasses(
  sticky?: "" | "top" | "bottom",
  stickyOn?: Array<"desktop" | "tablet" | "mobile">,
  isMatched = true,
): string {
  if (!sticky) return "";
  const devices = stickyOn && stickyOn.length > 0 ? stickyOn : ["desktop", "tablet", "mobile"];
  const prefix = sticky === "bottom" ? "elementor-sticky-bottom" : "elementor-sticky-top";
  const out: string[] = isMatched ? ["elementor-sticky"] : [];
  if (devices.includes("desktop")) out.push(`${prefix}-desktop`);
  if (devices.includes("tablet")) out.push(`${prefix}-tablet`);
  if (devices.includes("mobile")) out.push(`${prefix}-mobile`);
  return out.join(" ");
}

function SectionNode({
  element,
  context,
  registry,
  isPromotedHero,
  promotedHeroSectionId,
}: {
  element: ElementorSectionElement;
  context: ElementorRenderContext;
  registry: WidgetRegistry;
  isPromotedHero: boolean;
  promotedHeroSectionId?: string;
}) {
  const [stickyMatched, setStickyMatched] = useState(
    () =>
      !element.settings.sticky_on ||
      element.settings.sticky_on.length === 0 ||
      element.settings.sticky_on.includes("desktop"),
  );
  const [stickyActive, setStickyActive] = useState(false);
  const [spacerHeight, setSpacerHeight] = useState(0);
  const sectionRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!element.settings.sticky || typeof window === "undefined") return;
    const threshold = element.settings.sticky_effects_offset ?? 0;
    const onUpdate = () => {
      const matched = matchesStickyBreakpoint(element.settings.sticky_on);
      setStickyMatched(matched);
      setStickyActive(matched && window.scrollY > threshold);
      if (element.settings.sticky === "bottom" && sectionRef.current) {
        setSpacerHeight(matched ? sectionRef.current.offsetHeight : 0);
      }
    };
    onUpdate();
    window.addEventListener("scroll", onUpdate, { passive: true });
    window.addEventListener("resize", onUpdate, { passive: true });
    return () => {
      window.removeEventListener("scroll", onUpdate);
      window.removeEventListener("resize", onUpdate);
    };
  }, [element.settings.sticky, element.settings.sticky_effects_offset, element.settings.sticky_on]);

  const shapeTop: ElementorShapeDivider | undefined =
    element.settings.shape_divider_top || element.settings.shape_top
      ? {
          ...element.settings.shape_top,
          type: element.settings.shape_divider_top || element.settings.shape_top?.type || "tilt",
          color: element.settings.shape_divider_top_color ?? element.settings.shape_top?.color,
          width: element.settings.shape_divider_top_width ?? element.settings.shape_top?.width,
          height: element.settings.shape_divider_top_height ?? element.settings.shape_top?.height,
          flip: element.settings.shape_divider_top_flip ?? element.settings.shape_top?.flip,
          negative:
            element.settings.shape_divider_top_negative ?? element.settings.shape_top?.negative,
          above_content:
            element.settings.shape_divider_top_above_content ??
            element.settings.shape_top?.above_content,
        }
      : undefined;

  const shapeBottom: ElementorShapeDivider | undefined =
    element.settings.shape_divider_bottom || element.settings.shape_bottom
      ? {
          ...element.settings.shape_bottom,
          type:
            element.settings.shape_divider_bottom || element.settings.shape_bottom?.type || "tilt",
          color:
            element.settings.shape_divider_bottom_color ?? element.settings.shape_bottom?.color,
          width:
            element.settings.shape_divider_bottom_width ?? element.settings.shape_bottom?.width,
          height:
            element.settings.shape_divider_bottom_height ?? element.settings.shape_bottom?.height,
          flip: element.settings.shape_divider_bottom_flip ?? element.settings.shape_bottom?.flip,
          negative:
            element.settings.shape_divider_bottom_negative ??
            element.settings.shape_bottom?.negative,
          above_content:
            element.settings.shape_divider_bottom_above_content ??
            element.settings.shape_bottom?.above_content,
        }
      : undefined;

  const heroBgUrl = isPromotedHero ? element.settings.background_image?.url : undefined;
  const slideshowBgUrl =
    !heroBgUrl && element.settings.background_background === "slideshow"
      ? element.settings.background_slideshow_gallery?.[0]?.url
      : undefined;
  const heroMedia = heroBgUrl
    ? (context.resolveMedia?.(heroBgUrl) ?? { src: heroBgUrl })
    : undefined;
  const slideshowMedia = slideshowBgUrl
    ? (context.resolveMedia?.(slideshowBgUrl) ?? { src: slideshowBgUrl })
    : undefined;
  const hasOverlay =
    Boolean(element.settings.background_overlay_color) ||
    element.cssClasses.includes("has-bg-overlay") ||
    element.scopedCss.some((r) => r.selector.includes("bg-overlay"));

  const sectionClasses = [
    getSectionClasses(element.settings, element.cssClasses),
    getStickyClasses(element.settings.sticky, element.settings.sticky_on, stickyMatched),
    stickyActive ? "elementor-sticky--active" : "",
    element.settings.css_classes ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  // Pass sticky_offset as CSS custom property consumed ONLY inside sticky media queries
  const stickyOffsetStyle =
    element.settings.sticky && element.settings.sticky_offset
      ? ({ "--e-sticky-offset": `${element.settings.sticky_offset}px` } as React.CSSProperties)
      : undefined;

  const containerClasses = getSectionContainerClasses(element.settings, element.cssClasses);

  return (
    <>
      <section
        ref={sectionRef}
        id={element.settings._element_id || undefined}
        data-el-id={element.id}
        data-el-type="section"
        data-is-inner={element.isInner ? "true" : undefined}
        className={sectionClasses}
        style={stickyOffsetStyle}
      >
        {heroMedia?.src ? (
          <img
            src={heroMedia.src}
            srcSet={heroMedia.srcSet}
            sizes="100vw"
            alt=""
            aria-hidden="true"
            width={heroMedia.width}
            height={heroMedia.height}
            fetchPriority="high"
            loading="eager"
            decoding="sync"
            style={{
              objectPosition: element.settings.background_position || "center center",
              objectFit: element.settings.background_size === "contain" ? "contain" : "cover",
            }}
            className="pointer-events-none absolute inset-0 z-0 h-full w-full"
          />
        ) : slideshowMedia?.src ? (
          <img
            src={slideshowMedia.src}
            srcSet={slideshowMedia.srcSet}
            sizes="100vw"
            alt=""
            aria-hidden="true"
            width={slideshowMedia.width ?? 1400}
            height={slideshowMedia.height ?? 900}
            loading="lazy"
            decoding="async"
            className="pointer-events-none absolute inset-0 z-0 h-full w-full object-cover object-center"
          />
        ) : null}
        {hasOverlay ? (
          <div data-el-part="bg-overlay" className="elementor-bg-overlay" aria-hidden="true" />
        ) : null}
        {shapeTop ? renderShapeDividerSvg(shapeTop, "top") : null}
        {shapeBottom ? renderShapeDividerSvg(shapeBottom, "bottom") : null}

        <div data-el-part="container" className={containerClasses}>
          {element.elements.map((child) => (
            <ElementNode
              key={child.id}
              element={child}
              context={context}
              registry={registry}
              parentSectionGap={element.settings.gap}
              promotedHeroSectionId={promotedHeroSectionId}
            />
          ))}
        </div>
      </section>
      {element.settings.sticky === "bottom" ? (
        <div
          aria-hidden="true"
          className={getStickySpacerClasses(element.settings.sticky_on)}
          style={{ height: spacerHeight > 0 ? `${spacerHeight}px` : "56px" }}
        />
      ) : null}
    </>
  );
}

function ColumnNode({
  element,
  context,
  registry,
  parentSectionGap,
  promotedHeroSectionId,
}: {
  element: ElementorColumnElement;
  context: ElementorRenderContext;
  registry: WidgetRegistry;
  parentSectionGap?: ElementorSectionElement["settings"]["gap"];
  promotedHeroSectionId?: string;
}) {
  const colClasses = [
    getColumnClasses(element.settings, element.cssClasses),
    element.settings.css_classes ?? "",
  ]
    .filter(Boolean)
    .join(" ");
  const wrapGapClass = getColumnWrapGapClass(parentSectionGap ?? "default");
  const customSlotAfter = context.customSlots?.[`column-after:${element.id}`];

  return (
    <div data-el-id={element.id} data-el-type="column" className={colClasses}>
      <div data-el-part="column-wrap" className={`elementor-column-wrap ${wrapGapClass}`}>
        {element.elements.map((child) => (
          <ElementNode
            key={child.id}
            element={child}
            context={context}
            registry={registry}
            parentSectionGap={parentSectionGap}
            promotedHeroSectionId={promotedHeroSectionId}
          />
        ))}
        {customSlotAfter ?? null}
      </div>
    </div>
  );
}

function ContainerNode({
  element,
  context,
  registry,
  isPromotedHero,
  promotedHeroSectionId,
}: {
  element: ElementorContainerElement;
  context: ElementorRenderContext;
  registry: WidgetRegistry;
  isPromotedHero: boolean;
  promotedHeroSectionId?: string;
}) {
  const [stickyMatched, setStickyMatched] = useState(
    () =>
      !element.settings.sticky_on ||
      element.settings.sticky_on.length === 0 ||
      element.settings.sticky_on.includes("desktop"),
  );
  const [stickyActive, setStickyActive] = useState(false);
  const [spacerHeight, setSpacerHeight] = useState(0);
  const [slideState, setSlideState] = useState<{ current: number; prev: number | null }>({
    current: 0,
    prev: null,
  });
  const containerRef = useRef<HTMLElement | null>(null);

  const slideshowGallery = useMemo(
    () =>
      element.settings.background_background === "slideshow"
        ? (element.settings.background_slideshow_gallery ?? []).filter((item) => Boolean(item.url))
        : [],
    [element.settings.background_background, element.settings.background_slideshow_gallery],
  );

  useEffect(() => {
    if (slideshowGallery.length <= 1 || typeof window === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const rawDuration = Number(element.settings.background_slideshow_slide_duration);
    const intervalMs = Number.isFinite(rawDuration) && rawDuration >= 1000 ? rawDuration : 5000;
    const timer = globalThis.setInterval(() => {
      setSlideState((s) => ({
        current: (s.current + 1) % slideshowGallery.length,
        prev: s.current,
      }));
    }, intervalMs);
    return () => globalThis.clearInterval(timer);
  }, [slideshowGallery.length, element.settings.background_slideshow_slide_duration]);

  const nextSlideUrl =
    slideshowGallery.length > 1
      ? slideshowGallery[(slideState.current + 1) % slideshowGallery.length]?.url
      : undefined;
  const resolveMediaFn = context.resolveMedia;

  // Preload upcoming slide via detached Image object (never mounts an invisible opacity-0 lazy <img>)
  useEffect(() => {
    if (!nextSlideUrl || typeof window === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const resolved = resolveMediaFn?.(nextSlideUrl) ?? { src: nextSlideUrl };
    if (resolved.src) {
      const preloader = new window.Image();
      if (resolved.srcSet) {
        preloader.sizes = "(max-width: 767px) 150vh, 100vw";
        preloader.srcset = resolved.srcSet;
      }
      preloader.src = resolved.src;
    }
  }, [nextSlideUrl, resolveMediaFn]);

  useEffect(() => {
    if (!element.settings.sticky || typeof window === "undefined") return;
    const threshold = element.settings.sticky_effects_offset ?? 0;
    const onUpdate = () => {
      const matched = matchesStickyBreakpoint(element.settings.sticky_on);
      setStickyMatched(matched);
      setStickyActive(matched && window.scrollY > threshold);
      if (element.settings.sticky === "bottom" && containerRef.current) {
        setSpacerHeight(matched ? containerRef.current.offsetHeight : 0);
      }
    };
    onUpdate();
    window.addEventListener("scroll", onUpdate, { passive: true });
    window.addEventListener("resize", onUpdate, { passive: true });
    return () => {
      window.removeEventListener("scroll", onUpdate);
      window.removeEventListener("resize", onUpdate);
    };
  }, [element.settings.sticky, element.settings.sticky_effects_offset, element.settings.sticky_on]);

  const shapeTop: ElementorShapeDivider | undefined =
    element.settings.shape_divider_top || element.settings.shape_top
      ? {
          ...element.settings.shape_top,
          type: element.settings.shape_divider_top || element.settings.shape_top?.type || "tilt",
          color: element.settings.shape_divider_top_color ?? element.settings.shape_top?.color,
          width: element.settings.shape_divider_top_width ?? element.settings.shape_top?.width,
          height: element.settings.shape_divider_top_height ?? element.settings.shape_top?.height,
          flip: element.settings.shape_divider_top_flip ?? element.settings.shape_top?.flip,
          negative:
            element.settings.shape_divider_top_negative ?? element.settings.shape_top?.negative,
          above_content:
            element.settings.shape_divider_top_above_content ??
            element.settings.shape_top?.above_content,
        }
      : undefined;

  const shapeBottom: ElementorShapeDivider | undefined =
    element.settings.shape_divider_bottom || element.settings.shape_bottom
      ? {
          ...element.settings.shape_bottom,
          type:
            element.settings.shape_divider_bottom || element.settings.shape_bottom?.type || "tilt",
          color:
            element.settings.shape_divider_bottom_color ?? element.settings.shape_bottom?.color,
          width:
            element.settings.shape_divider_bottom_width ?? element.settings.shape_bottom?.width,
          height:
            element.settings.shape_divider_bottom_height ?? element.settings.shape_bottom?.height,
          flip: element.settings.shape_divider_bottom_flip ?? element.settings.shape_bottom?.flip,
          negative:
            element.settings.shape_divider_bottom_negative ??
            element.settings.shape_bottom?.negative,
          above_content:
            element.settings.shape_divider_bottom_above_content ??
            element.settings.shape_bottom?.above_content,
        }
      : undefined;

  const isBoxed =
    element.settings.content_width !== "full" && !element.cssClasses.includes("e-con-full");
  const extraClasses = element.cssClasses.filter(
    (c) =>
      !c.startsWith("elementor-element") &&
      !c.startsWith("elementor-hidden-") &&
      !c.startsWith("elementor-sticky") &&
      c !== "e-con" &&
      c !== "e-flex" &&
      c !== "e-grid" &&
      c !== "e-con-boxed" &&
      c !== "e-con-full" &&
      c !== "e-parent" &&
      c !== "e-child",
  );
  const ContainerTag = element.settings.html_tag ?? "div";
  const isMainLandmark = ContainerTag === "main";
  const cls = [
    getContainerClasses(element.settings, element.cssClasses, Boolean(element.isInner)),
    getStickyClasses(element.settings.sticky, element.settings.sticky_on, stickyMatched),
    stickyActive ? "elementor-sticky--active" : "",
    isMainLandmark ? "focus:outline-none" : "",
    ...extraClasses,
    element.settings.css_classes ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  const stickyOffsetStyle =
    element.settings.sticky && element.settings.sticky_offset
      ? ({ "--e-sticky-offset": `${element.settings.sticky_offset}px` } as React.CSSProperties)
      : undefined;

  const heroBgUrl =
    isPromotedHero && slideshowGallery.length === 0
      ? element.settings.background_image?.url
      : undefined;
  const heroMedia = heroBgUrl
    ? (context.resolveMedia?.(heroBgUrl) ?? { src: heroBgUrl })
    : undefined;

  const childNodes = element.elements.map((child) => (
    <ElementNode
      key={child.id}
      element={child}
      context={context}
      registry={registry}
      promotedHeroSectionId={promotedHeroSectionId}
    />
  ));

  const mountedSlideIndices = new Set<number>([slideState.current]);
  if (slideState.prev !== null && slideState.prev < slideshowGallery.length) {
    mountedSlideIndices.add(slideState.prev);
  }

  return (
    <>
      <ContainerTag
        ref={containerRef as React.RefObject<HTMLDivElement & HTMLElement>}
        id={element.settings._element_id || undefined}
        tabIndex={isMainLandmark ? -1 : undefined}
        data-el-id={element.id}
        data-el-type="container"
        data-is-inner={element.isInner ? "true" : undefined}
        className={cls}
        style={stickyOffsetStyle}
      >
        {slideshowGallery.length > 0 ? (
          <div
            aria-hidden="true"
            className="elementor-background-slideshow pointer-events-none absolute inset-0 z-0 overflow-hidden"
          >
            {slideshowGallery.map((item, idx) => {
              if (!mountedSlideIndices.has(idx)) return null;
              const resolved = context.resolveMedia?.(item.url) ?? { src: item.url };
              const isActive = idx === slideState.current;
              const isFirstHero = idx === 0 && isPromotedHero;
              return (
                <img
                  key={`${item.url}-${idx}`}
                  src={resolved.src}
                  srcSet={resolved.srcSet}
                  sizes="(max-width: 767px) 150vh, 100vw"
                  alt=""
                  aria-hidden="true"
                  width={resolved.width ?? 1400}
                  height={resolved.height ?? 900}
                  fetchPriority={isFirstHero ? "high" : undefined}
                  loading="eager"
                  decoding={isFirstHero ? "sync" : "async"}
                  className={`absolute inset-0 h-full w-full object-cover object-center transition-opacity duration-1000 ${
                    isActive ? "z-[1] opacity-100" : "z-0 opacity-0"
                  }`}
                />
              );
            })}
          </div>
        ) : heroMedia?.src ? (
          <img
            src={heroMedia.src}
            srcSet={heroMedia.srcSet}
            sizes="(max-width: 767px) 150vh, 100vw"
            alt=""
            aria-hidden="true"
            width={heroMedia.width}
            height={heroMedia.height}
            fetchPriority="high"
            loading="eager"
            decoding="sync"
            style={{
              objectPosition: element.settings.background_position || "center center",
              objectFit: element.settings.background_size === "contain" ? "contain" : "cover",
            }}
            className="pointer-events-none absolute inset-0 z-0 h-full w-full"
          />
        ) : null}
        {shapeTop ? renderShapeDividerSvg(shapeTop, "top") : null}
        {shapeBottom ? renderShapeDividerSvg(shapeBottom, "bottom") : null}
        {isBoxed ? (
          <div data-el-part="container" className="e-con-inner">
            {childNodes}
          </div>
        ) : (
          childNodes
        )}
      </ContainerTag>
      {element.settings.sticky === "bottom" ? (
        <div
          aria-hidden="true"
          className={getStickySpacerClasses(element.settings.sticky_on)}
          style={{ height: spacerHeight > 0 ? `${spacerHeight}px` : "56px" }}
        />
      ) : null}
    </>
  );
}

function WidgetNode({
  element,
  context,
  registry,
  promotedHeroSectionId,
}: {
  element: ElementorWidgetElement;
  context: ElementorRenderContext;
  registry: WidgetRegistry;
  promotedHeroSectionId?: string;
}) {
  const customSlotReplace = context.customSlots?.[`widget:${element.id}`];
  const visClasses = getVisibilityClasses(
    {
      hide_desktop: ElementorBoolSchema.parse(element.settings.hide_desktop),
      hide_tablet: ElementorBoolSchema.parse(element.settings.hide_tablet),
      hide_mobile: ElementorBoolSchema.parse(element.settings.hide_mobile),
    },
    element.cssClasses,
  );
  const isAbsolute =
    element.settings._position === "absolute" || element.cssClasses.includes("elementor-absolute");
  const isWidthAuto =
    element.settings._element_width === "auto" ||
    element.cssClasses.includes("elementor-widget__width-auto");
  const isWidthInitial =
    element.settings._element_width === "initial" ||
    element.cssClasses.includes("elementor-widget__width-initial");
  const isTransform = element.cssClasses.includes("e-transform");
  const globalClass = element.cssClasses.find((c) => /^elementor-global-\d+$/.test(c));
  const globalIdAttr =
    element.globalTemplateId !== undefined
      ? String(element.globalTemplateId)
      : globalClass?.replace("elementor-global-", "");
  const alignClasses = element.cssClasses.filter((c) =>
    /^elementor-(?:(?:tablet|mobile)-)?align-(?:left|center|right|justify|start|end)$/.test(c),
  );
  const customDomClasses = element.cssClasses.filter(
    (c) =>
      !c.startsWith("elementor-") &&
      !c.startsWith("e-") &&
      c !== "animated" &&
      c !== "fadeInUp" &&
      /^[a-zA-Z_-][a-zA-Z0-9_-]*$/.test(c),
  );
  const extraClasses = [
    ...alignClasses,
    ...customDomClasses,
    typeof element.settings.css_classes === "string" ? element.settings.css_classes : "",
    typeof element.settings._css_classes === "string" ? element.settings._css_classes : "",
  ];
  const stickyVal =
    element.settings.sticky === "top" || element.settings.sticky === "bottom"
      ? element.settings.sticky
      : undefined;
  const stickyOnVal = Array.isArray(element.settings.sticky_on)
    ? (element.settings.sticky_on.filter(
        (d): d is "desktop" | "tablet" | "mobile" =>
          d === "desktop" || d === "tablet" || d === "mobile",
      ) as Array<"desktop" | "tablet" | "mobile">)
    : undefined;
  const stickyOnKey = stickyOnVal?.join(",") ?? "";
  const parsedOffset = ElementorNumberSchema.safeParse(element.settings.sticky_offset);
  const stickyOffsetNum =
    parsedOffset.success && parsedOffset.data !== undefined ? parsedOffset.data : 0;
  const parsedEffects = ElementorNumberSchema.safeParse(element.settings.sticky_effects_offset);
  const stickyEffectsOffset =
    parsedEffects.success && parsedEffects.data !== undefined ? parsedEffects.data : 0;

  const [stickyMatched, setStickyMatched] = useState(
    () => !stickyOnVal || stickyOnVal.length === 0 || stickyOnVal.includes("desktop"),
  );
  const [stickyActive, setStickyActive] = useState(false);
  const [spacerHeight, setSpacerHeight] = useState(0);
  const widgetRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!stickyVal || typeof window === "undefined") return;
    const devices = stickyOnKey
      ? (stickyOnKey.split(",") as Array<"desktop" | "tablet" | "mobile">)
      : undefined;
    const onUpdate = () => {
      const matched = matchesStickyBreakpoint(devices);
      setStickyMatched(matched);
      if (!matched) {
        setStickyActive(false);
        setSpacerHeight(0);
        return;
      }
      if (stickyVal === "top" && widgetRef.current) {
        const topPos = widgetRef.current.getBoundingClientRect().top;
        setStickyActive(window.scrollY > stickyEffectsOffset && topPos <= stickyOffsetNum + 2);
      } else {
        setStickyActive(window.scrollY > stickyEffectsOffset);
      }
      if (stickyVal === "bottom" && widgetRef.current) {
        setSpacerHeight(widgetRef.current.offsetHeight);
      }
    };
    onUpdate();
    window.addEventListener("scroll", onUpdate, { passive: true });
    window.addEventListener("resize", onUpdate, { passive: true });
    return () => {
      window.removeEventListener("scroll", onUpdate);
      window.removeEventListener("resize", onUpdate);
    };
  }, [stickyVal, stickyEffectsOffset, stickyOffsetNum, stickyOnKey]);

  const stickyStyle =
    stickyVal && stickyOffsetNum
      ? ({ "--e-sticky-offset": `${stickyOffsetNum}px` } as React.CSSProperties)
      : undefined;

  const widgetClasses = [
    "elementor-widget-base",
    isAbsolute ? "elementor-absolute" : "",
    isWidthAuto ? "elementor-widget__width-auto" : "",
    isWidthInitial ? "elementor-widget__width-initial" : "",
    isTransform ? "e-transform" : "",
    getStickyClasses(stickyVal, stickyOnVal, stickyMatched),
    stickyActive ? "elementor-sticky--active" : "",
    visClasses,
    ...extraClasses,
  ]
    .filter(Boolean)
    .join(" ");

  if (customSlotReplace) {
    return (
      <>
        <div
          ref={widgetRef}
          data-el-id={element.id}
          data-el-type="widget"
          data-el-global={globalIdAttr}
          data-widget-type={element.widgetType}
          className={widgetClasses}
          style={stickyStyle}
        >
          {customSlotReplace}
        </div>
        {stickyVal === "bottom" ? (
          <div
            aria-hidden="true"
            className={getStickySpacerClasses(stickyOnVal)}
            style={{ height: spacerHeight > 0 ? `${spacerHeight}px` : "56px" }}
          />
        ) : null}
      </>
    );
  }

  const Component = Object.hasOwn(registry, element.widgetType)
    ? registry[element.widgetType]
    : undefined;
  const renderChildren = () =>
    element.elements.map((child) => (
      <ElementNode
        key={child.id}
        element={child}
        context={context}
        registry={registry}
        promotedHeroSectionId={promotedHeroSectionId}
      />
    ));

  if (!Component) {
    return (
      <div
        data-el-id={element.id}
        data-el-type="widget"
        data-widget-type={element.widgetType}
        className={widgetClasses}
      >
        <UnknownWidgetFallback element={element} context={context} reason="unregistered" />
      </div>
    );
  }

  // Validate known widget settings; fall back safely on schema drift without throwing
  let parsedSettings: Record<string, unknown> = element.settings;
  if (isKnownWidgetType(element.widgetType)) {
    const schema = WidgetSchemas[element.widgetType];
    const parsed = schema.safeParse(element.settings);
    if (!parsed.success) {
      return (
        <div
          data-el-id={element.id}
          data-el-type="widget"
          data-widget-type={element.widgetType}
          className={widgetClasses}
        >
          <UnknownWidgetFallback element={element} context={context} reason="schema-invalid" />
        </div>
      );
    }
    parsedSettings = parsed.data;
  }

  return (
    <>
      <div
        ref={widgetRef}
        id={
          typeof element.settings._element_id === "string" && element.settings._element_id
            ? element.settings._element_id
            : undefined
        }
        data-el-id={element.id}
        data-el-type="widget"
        data-el-global={globalIdAttr}
        data-widget-type={element.widgetType}
        className={widgetClasses}
        style={stickyStyle}
      >
        <Component
          element={element}
          settings={parsedSettings}
          context={context}
          renderChildren={renderChildren}
        />
      </div>
      {stickyVal === "bottom" ? (
        <div
          aria-hidden="true"
          className={getStickySpacerClasses(stickyOnVal)}
          style={{ height: spacerHeight > 0 ? `${spacerHeight}px` : "56px" }}
        />
      ) : null}
    </>
  );
}

function ElementNode({
  element,
  context,
  registry,
  parentSectionGap,
  promotedHeroSectionId,
}: {
  element: ElementorElement;
  context: ElementorRenderContext;
  registry: WidgetRegistry;
  parentSectionGap?: ElementorSectionElement["settings"]["gap"];
  promotedHeroSectionId?: string;
}) {
  switch (element.elType) {
    case "section":
      return (
        <SectionNode
          element={element}
          context={context}
          registry={registry}
          isPromotedHero={
            promotedHeroSectionId === element.id || Boolean(element.settings.promote_hero_image)
          }
          promotedHeroSectionId={promotedHeroSectionId}
        />
      );
    case "column":
      return (
        <ColumnNode
          element={element}
          context={context}
          registry={registry}
          parentSectionGap={parentSectionGap}
          promotedHeroSectionId={promotedHeroSectionId}
        />
      );
    case "container":
      return (
        <ContainerNode
          element={element}
          context={context}
          registry={registry}
          isPromotedHero={
            promotedHeroSectionId === element.id || Boolean(element.settings.promote_hero_image)
          }
          promotedHeroSectionId={promotedHeroSectionId}
        />
      );
    case "widget":
      return (
        <WidgetNode
          element={element}
          context={context}
          registry={registry}
          promotedHeroSectionId={promotedHeroSectionId}
        />
      );
  }
}

export interface ElementorDocumentRendererProps {
  document: ElementorDocument | unknown;
  kit: ElementorKit | unknown;
  registry: WidgetRegistry;
  pathname: string;
  emitKitStyles?: boolean;
  promotedHeroSectionId?: string;
  LinkComponent?: ElementorRenderContext["LinkComponent"];
  resolveHref?: ElementorRenderContext["resolveHref"];
  resolveMedia?: ElementorRenderContext["resolveMedia"];
  onFormSubmit?: ElementorRenderContext["onFormSubmit"];
  getFormToken?: ElementorRenderContext["getFormToken"];
  onUnknownWidget?: ElementorRenderContext["onUnknownWidget"];
  onPopupOpen?: ElementorRenderContext["onPopupOpen"];
  activePopupId?: ElementorRenderContext["activePopupId"];
  popupDialogId?: ElementorRenderContext["popupDialogId"];
  renderTemplate?: ElementorRenderContext["renderTemplate"];
  skipValidation?: boolean;
  slotContent?: ReactNode;
  customSlots?: Record<string, ReactNode>;
  className?: string;
}

/**
 * Primary Elementor JSON -> React Renderer.
 * Accepts validated (or raw unknown) Elementor JSON + Kit globals, emits scoped deterministic CSS
 * with the Tailwind v4 `@layer` prelude, and renders every Section/Container/Column/Widget cleanly.
 */
export function ElementorDocumentRenderer({
  document: rawDoc,
  kit: rawKit,
  registry,
  pathname,
  emitKitStyles = false,
  promotedHeroSectionId,
  LinkComponent,
  resolveHref,
  resolveMedia,
  onFormSubmit,
  getFormToken,
  onUnknownWidget,
  onPopupOpen,
  activePopupId,
  popupDialogId,
  renderTemplate,
  skipValidation = false,
  slotContent,
  customSlots,
  className,
}: ElementorDocumentRendererProps) {
  const doc = useMemo(
    () => (skipValidation ? (rawDoc as ElementorDocument) : ElementorDocumentSchema.parse(rawDoc)),
    [rawDoc, skipValidation],
  );
  const kit = useMemo(
    () => (skipValidation ? (rawKit as ElementorKit) : ElementorKitSchema.parse(rawKit)),
    [rawKit, skipValidation],
  );

  const promotedSet = useMemo(() => {
    const s = new Set<string>();
    const checkSection = (els: ElementorElement[]) => {
      for (const el of els) {
        if (
          (el.elType === "section" || el.elType === "container") &&
          (el.id === promotedHeroSectionId || el.settings.promote_hero_image) &&
          el.settings.background_image?.url
        ) {
          s.add(el.id);
        }
        checkSection(el.elements);
      }
    };
    checkSection(doc.elements);
    return s;
  }, [doc.elements, promotedHeroSectionId]);

  const resolveMediaUrl = useMemo(
    () => (resolveMedia ? (u: string) => resolveMedia(u).src : undefined),
    [resolveMedia],
  );

  const kitCss = useMemo(
    () => (emitKitStyles ? buildKitRootVariablesCss(kit, { resolveMediaUrl }) : ""),
    [emitKitStyles, kit, resolveMediaUrl],
  );

  const docCss = useMemo(
    () =>
      buildDocumentScopedCss(doc, {
        resolveMediaUrl,
        promotedHeroSectionIds: promotedSet,
      }),
    [doc, resolveMediaUrl, promotedSet],
  );

  const context: ElementorRenderContext = useMemo(
    () => ({
      kit,
      document: doc,
      pathname,
      LinkComponent,
      resolveHref,
      resolveMedia,
      onFormSubmit,
      getFormToken,
      onUnknownWidget,
      onPopupOpen,
      activePopupId,
      popupDialogId,
      renderTemplate,
      slotContent,
      customSlots,
    }),
    [
      kit,
      doc,
      pathname,
      LinkComponent,
      resolveHref,
      resolveMedia,
      onFormSubmit,
      getFormToken,
      onUnknownWidget,
      onPopupOpen,
      activePopupId,
      popupDialogId,
      renderTemplate,
      slotContent,
      customSlots,
    ],
  );

  return (
    <div
      data-elementor-document={doc.documentId}
      data-elementor-post-id={doc.postId}
      data-elementor-type={doc.docType}
      className={`elementor-kit ${className ?? ""}`.trim()}
    >
      {kitCss ? (
        <style
          data-elementor-kit-styles={kit.kitId}
          // biome-ignore lint/security/noDangerouslySetInnerHtml: deterministic Kit token CSS
          dangerouslySetInnerHTML={{ __html: kitCss }}
        />
      ) : null}
      {docCss ? (
        <style
          data-elementor-doc-styles={doc.documentId}
          // biome-ignore lint/security/noDangerouslySetInnerHtml: sanitized deterministic scoped CSS with @layer prelude
          dangerouslySetInnerHTML={{ __html: docCss }}
        />
      ) : null}
      {doc.elements.map((el) => (
        <ElementNode
          key={el.id}
          element={el}
          context={context}
          registry={registry}
          promotedHeroSectionId={promotedHeroSectionId}
        />
      ))}
    </div>
  );
}
