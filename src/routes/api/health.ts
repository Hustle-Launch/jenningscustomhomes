import { createFileRoute } from "@tanstack/react-router";
import { getServerEnv } from "@/lib/env.server";

const methodNotAllowed = () =>
  new Response("Method Not Allowed", {
    status: 405,
    headers: { Allow: "GET, HEAD", "X-Robots-Tag": "noindex, nofollow" },
  });

export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: async () => {
        const env = getServerEnv();
        const integrations = {
          convex: Boolean(env.convexUrl && env.convexIngestSecret),
          resend: Boolean(env.resendApiKey && env.resendFromEmail),
          sentry: Boolean(env.sentryDsn),
          posthog: Boolean(env.posthogKey),
        };
        return Response.json(
          {
            ok: true,
            integrations,
          },
          {
            status: 200,
            headers: {
              "Cache-Control": "no-store",
              "X-Robots-Tag": "noindex, nofollow",
            },
          },
        );
      },
      POST: methodNotAllowed,
      PUT: methodNotAllowed,
      PATCH: methodNotAllowed,
      DELETE: methodNotAllowed,
      ANY: methodNotAllowed,
    },
  },
});
