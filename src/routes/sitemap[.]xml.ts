import { createFileRoute } from "@tanstack/react-router";
import { getServerEnv } from "@/lib/env.server";
import { CANONICAL_ORIGIN, SITEMAP_ROUTES } from "@/lib/seo";

const PRODUCTION_HOSTS = new Set(["www.jenningscustomhomes.com", "jenningscustomhomes.com"]);

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function buildSitemapXml(): string {
  const urls = SITEMAP_ROUTES.map((route) => {
    const loc = `${CANONICAL_ORIGIN}${route.path}`;
    return [
      "  <url>",
      `    <loc>${escapeXml(loc)}</loc>`,
      `    <lastmod>${escapeXml(route.lastmod)}</lastmod>`,
      "  </url>",
    ].join("\n");
  }).join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

const methodNotAllowed = () =>
  new Response("Method Not Allowed", {
    status: 405,
    headers: { Allow: "GET, HEAD" },
  });

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const hostname = new URL(request.url).hostname.toLowerCase();
        const isProd = PRODUCTION_HOSTS.has(hostname) && getServerEnv().appEnv === "production";
        const xml = buildSitemapXml();
        return new Response(xml, {
          status: 200,
          headers: {
            "Content-Type": "application/xml; charset=utf-8",
            "Cache-Control": isProd ? "public, max-age=3600" : "no-store",
            Vary: "Host",
            ...(!isProd ? { "X-Robots-Tag": "noindex, nofollow" } : {}),
          },
        });
      },
      POST: methodNotAllowed,
      PUT: methodNotAllowed,
      PATCH: methodNotAllowed,
      DELETE: methodNotAllowed,
      ANY: methodNotAllowed,
    },
  },
});
