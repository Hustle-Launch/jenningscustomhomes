import { createFileRoute } from "@tanstack/react-router";
import { getServerEnv } from "@/lib/env.server";
import { CANONICAL_ORIGIN } from "@/lib/seo";

const PRODUCTION_HOSTS = new Set(["www.jenningscustomhomes.com", "jenningscustomhomes.com"]);

const methodNotAllowed = () =>
  new Response("Method Not Allowed", {
    status: 405,
    headers: { Allow: "GET, HEAD" },
  });

export const Route = createFileRoute("/robots.txt")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const hostname = new URL(request.url).hostname.toLowerCase();
        const isProd = PRODUCTION_HOSTS.has(hostname) && getServerEnv().appEnv === "production";

        const body = isProd
          ? [
              "User-agent: *",
              "Allow: /",
              "Disallow: /api/",
              "",
              `Sitemap: ${CANONICAL_ORIGIN}/sitemap.xml`,
              "",
            ].join("\n")
          : ["User-agent: *", "Disallow: /", ""].join("\n");

        return new Response(body, {
          status: 200,
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "public, max-age=300",
            Vary: "Host",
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
