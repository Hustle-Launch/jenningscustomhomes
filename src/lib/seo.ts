import { ENV } from "varlock/env";

export const CANONICAL_ORIGIN = "https://www.jenningscustomhomes.com";

export const JENNINGS_NAP = {
  legalName: "Jennings Custom Homes",
  telephoneDisplay: "828-743-2307",
  telephoneE164: "+1-828-743-2307",
  email: "sam@jenningscustomhomes.com",
  streetAddress: "83 Village Walk Wy",
  addressLocality: "Cashiers",
  addressRegion: "NC",
  postalCode: "28717",
  addressCountry: "US",
  salesContact: "Sam Jennings",
  url: CANONICAL_ORIGIN,
  logoUrl: `${CANONICAL_ORIGIN}/images/JCH-Logo.svg`,
} as const;

const WNC_AREA_SERVED = [
  {
    "@type": "City",
    name: "Highlands",
    containedInPlace: { "@type": "State", name: "North Carolina" },
  },
  {
    "@type": "City",
    name: "Cashiers",
    containedInPlace: { "@type": "State", name: "North Carolina" },
  },
  {
    "@type": "Place",
    name: "Lake Glenville",
    containedInPlace: { "@type": "State", name: "North Carolina" },
  },
  {
    "@type": "AdministrativeArea",
    name: "Jackson County",
    containedInPlace: { "@type": "State", name: "North Carolina" },
  },
  {
    "@type": "AdministrativeArea",
    name: "Macon County",
    containedInPlace: { "@type": "State", name: "North Carolina" },
  },
] as const;

interface RouteSeoSpec {
  path: string;
  title: string;
  description: string;
  ogImage: string;
  robots:
    | "index, follow, max-snippet:-1, max-video-preview:-1, max-image-preview:large"
    | "noindex, follow";
  includeInSitemap: boolean;
  lastmod: string;
}

export const ROUTE_SEO = {
  home: {
    path: "/",
    title: "Jennings Custom Homes – Custom Luxury Home Builder Highlands, NC",
    description:
      "Jennings Custom Homes builds custom luxury mountain homes in Highlands, Cashiers, Lake Glenville, and Western North Carolina with craftsmanship and transparency.",
    ogImage:
      "/images/opt/Custom-Luxury-Home-Builder-Highlands-NC-Jennings-Custom-Homes-Favorite.webp",
    robots: "index, follow, max-snippet:-1, max-video-preview:-1, max-image-preview:large",
    includeInSitemap: true,
    lastmod: "2024-10-24T06:28:24-04:00",
  },
  about: {
    path: "/about/",
    title: "About – Jennings Custom Homes",
    description:
      "Meet the Jennings Custom Homes team — experienced custom luxury home builders serving Cashiers, Highlands, and Western North Carolina.",
    ogImage:
      "/images/opt/Custom-Luxury-Home-Builder-Highlands-NC-Jennings-Custom-Homes-Team-4.webp",
    robots: "index, follow, max-snippet:-1, max-video-preview:-1, max-image-preview:large",
    includeInSitemap: true,
    lastmod: "2024-09-06T20:08:08-04:00",
  },
  "home-building-process": {
    path: "/home-building-process/",
    title: "Process – Jennings Custom Homes",
    description:
      "Discover Jennings Custom Homes' step-by-step custom home building process from consultation and architectural planning to construction and handover in Highlands & Cashiers, NC.",
    ogImage:
      "/images/opt/Custom-Luxury-Home-Builder-Highlands-NC-Jennings-Custom-Homes-Living.webp",
    robots: "index, follow, max-snippet:-1, max-video-preview:-1, max-image-preview:large",
    includeInSitemap: true,
    lastmod: "2024-10-24T06:31:00-04:00",
  },
  "builder-projects": {
    path: "/builder-projects/",
    title: "Projects – Jennings Custom Homes",
    description:
      "Browse custom luxury homes built by Jennings Custom Homes across Lake Glenville, Lonesome Valley, Cashiers, and Highlands, North Carolina.",
    ogImage:
      "/images/opt/Custom-Luxury-Home-Builder-Highlands-NC-Jennings-Custom-Homes-Lake-Glenville-Mountain-Home-1.webp",
    robots: "index, follow, max-snippet:-1, max-video-preview:-1, max-image-preview:large",
    includeInSitemap: true,
    lastmod: "2024-09-06T22:38:08-04:00",
  },
  contact: {
    path: "/contact/",
    title: "Contact – Jennings Custom Homes",
    description:
      "Contact Jennings Custom Homes in Cashiers, NC at 828-743-2307 or visit 83 Village Walk Wy to start planning your custom luxury mountain home.",
    ogImage:
      "/images/opt/Custom-Luxury-Home-Builder-Highlands-NC-Jennings-Custom-Homes-Team-4.webp",
    robots: "index, follow, max-snippet:-1, max-video-preview:-1, max-image-preview:large",
    includeInSitemap: true,
    lastmod: "2024-06-05T11:34:38-04:00",
  },
  blog: {
    path: "/blog/",
    title: "Blog – Jennings Custom Homes",
    description: "Updates and articles from Jennings Custom Homes in Cashiers & Highlands, NC.",
    ogImage:
      "/images/opt/Custom-Luxury-Home-Builder-Highlands-NC-Jennings-Custom-Homes-Favorite.webp",
    robots: "noindex, follow",
    includeInSitemap: false,
    lastmod: "2024-05-31T12:06:29-04:00",
  },
  "privacy-policy": {
    path: "/privacy-policy/",
    title: "Privacy Policy – Jennings Custom Homes",
    description: "Privacy Policy for Jennings Custom Homes.",
    ogImage:
      "/images/opt/Custom-Luxury-Home-Builder-Highlands-NC-Jennings-Custom-Homes-Favorite.webp",
    robots: "index, follow, max-snippet:-1, max-video-preview:-1, max-image-preview:large",
    includeInSitemap: true,
    lastmod: "2024-06-05T11:24:34-04:00",
  },
  "thank-you": {
    path: "/thank-you/",
    title: "Thank You – Jennings Custom Homes",
    description: "Thank you for contacting Jennings Custom Homes. Our team will reach out shortly.",
    ogImage:
      "/images/opt/Custom-Luxury-Home-Builder-Highlands-NC-Jennings-Custom-Homes-Favorite.webp",
    robots: "noindex, follow",
    includeInSitemap: false,
    lastmod: "2024-06-05T11:12:26-04:00",
  },
} satisfies Record<string, RouteSeoSpec>;

type RouteSeoSlug = keyof typeof ROUTE_SEO;

export const SITEMAP_ROUTES = Object.values(ROUTE_SEO).filter((r) => r.includeInSitemap);

export function serializeJsonLd(data: Record<string, unknown>): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function getGlobalJsonLd(): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": ["HomeAndConstructionBusiness", "LocalBusiness"],
        "@id": `${CANONICAL_ORIGIN}/#business`,
        name: JENNINGS_NAP.legalName,
        url: `${CANONICAL_ORIGIN}/`,
        logo: JENNINGS_NAP.logoUrl,
        image: `${CANONICAL_ORIGIN}/images/opt/Custom-Luxury-Home-Builder-Highlands-NC-Jennings-Custom-Homes-Favorite.webp`,
        description:
          "Custom luxury mountain home builder serving Highlands, Cashiers, Lake Glenville, and Western North Carolina.",
        telephone: JENNINGS_NAP.telephoneE164,
        email: JENNINGS_NAP.email,
        address: {
          "@type": "PostalAddress",
          streetAddress: JENNINGS_NAP.streetAddress,
          addressLocality: JENNINGS_NAP.addressLocality,
          addressRegion: JENNINGS_NAP.addressRegion,
          postalCode: JENNINGS_NAP.postalCode,
          addressCountry: JENNINGS_NAP.addressCountry,
        },
        contactPoint: {
          "@type": "ContactPoint",
          contactType: "sales",
          name: JENNINGS_NAP.salesContact,
          telephone: JENNINGS_NAP.telephoneE164,
          email: JENNINGS_NAP.email,
          areaServed: "US-NC",
          availableLanguage: "English",
        },
        areaServed: WNC_AREA_SERVED,
      },
      {
        "@type": "WebSite",
        "@id": `${CANONICAL_ORIGIN}/#website`,
        url: `${CANONICAL_ORIGIN}/`,
        name: JENNINGS_NAP.legalName,
        publisher: { "@id": `${CANONICAL_ORIGIN}/#business` },
        inLanguage: "en-US",
      },
    ],
  };
}

export function buildRouteHead(slug: RouteSeoSlug) {
  const spec: RouteSeoSpec = ROUTE_SEO[slug];
  const canonical = `${CANONICAL_ORIGIN}${spec.path}`;
  const ogImageUrl = spec.ogImage.startsWith("http")
    ? spec.ogImage
    : `${CANONICAL_ORIGIN}${spec.ogImage}`;

  const isProdEnv = ENV.VITE_APP_ENV === "production";
  const robotsContent = isProdEnv ? spec.robots : "noindex, nofollow";

  return {
    meta: [
      { title: spec.title },
      { name: "description", content: spec.description },
      { name: "robots", content: robotsContent },
      { property: "og:type", content: "website" },
      { property: "og:locale", content: "en_US" },
      { property: "og:site_name", content: JENNINGS_NAP.legalName },
      { property: "og:url", content: canonical },
      { property: "og:title", content: spec.title },
      { property: "og:description", content: spec.description },
      { property: "og:image", content: ogImageUrl },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: spec.title },
      { name: "twitter:description", content: spec.description },
      { name: "twitter:image", content: ogImageUrl },
    ],
    links: [{ rel: "canonical", href: canonical }],
  };
}
