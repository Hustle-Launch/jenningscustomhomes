import * as Sentry from "@sentry/cloudflare";
import startHandler from "@tanstack/react-start/server-entry";
import { ENV } from "varlock/env";
import videoSizesRaw from "./content/video-sizes.json";

const VIDEO_SIZES: ReadonlyMap<string, number> = new Map(
  Object.entries(videoSizesRaw as Record<string, number>),
);

const CANONICAL_HOST = "www.jenningscustomhomes.com";
const PRODUCTION_HOSTS = new Set([CANONICAL_HOST, "jenningscustomhomes.com"]);

const SITEMAP_REDIRECTS = new Set([
  "/sitemap_index.xml",
  "/page-sitemap.xml",
  "/post-sitemap.xml",
  "/wp-sitemap.xml",
  "/wp-sitemap-posts-page-1.xml",
  "/wp-sitemap-users-1.xml",
]);

const WP_SHORTLINK_MAP: ReadonlyMap<string, string> = new Map([
  ["2", "/"],
  ["11", "/privacy-policy/"],
  ["13", "/blog/"],
  ["236", "/about/"],
  ["269", "/contact/"],
  ["272", "/home-building-process/"],
  ["291", "/builder-projects/"],
  ["387", "/thank-you/"],
]);

interface WorkerEnv {
  ASSETS?: {
    fetch(request: Request | string): Promise<Response>;
  };
}

interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

declare class FixedLengthStream extends TransformStream<Uint8Array, Uint8Array> {
  constructor(expectedLength: number);
}

declare class HTMLRewriter {
  on(
    selector: string,
    handlers: { element?: (el: { setAttribute(name: string, value: string): void }) => void },
  ): HTMLRewriter;
  transform(response: Response): Response;
}

const NativeResponse = Response.prototype.constructor as typeof Response;

function applySecurityHeaderEntries(headers: Headers, hostname: string): void {
  const isProdHost = PRODUCTION_HOSTS.has(hostname.toLowerCase());
  let isProdEnv = false;
  try {
    isProdEnv = ENV.VITE_APP_ENV === "production";
  } catch {
    isProdEnv = false;
  }

  headers.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains");
  headers.set("X-Frame-Options", "SAMEORIGIN");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  headers.set(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' https://us.i.posthog.com https://us-assets.i.posthog.com https://static.cloudflareinsights.com",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: https:",
      "media-src 'self'",
      "connect-src 'self' https://us.i.posthog.com https://us-assets.i.posthog.com https://*.ingest.sentry.io https://*.ingest.us.sentry.io https://cloudflareinsights.com",
      "frame-src https://maps.google.com https://www.google.com https://google.com https://www.youtube-nocookie.com https://player.vimeo.com",
      "frame-ancestors 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; "),
  );

  // Fail closed: block search engine indexing on non-production hosts OR non-production builds
  if (!isProdHost || !isProdEnv) {
    headers.set("X-Robots-Tag", "noindex, nofollow");
  }
}

export function applySecurityHeaders(response: Response, hostname: string): Response {
  const headers = new Headers(response.headers);
  applySecurityHeaderEntries(headers, hostname);
  const secured = new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });

  const isProdHost = PRODUCTION_HOSTS.has(hostname.toLowerCase());
  const contentType = (headers.get("Content-Type") ?? "").toLowerCase();
  if (!isProdHost && contentType.includes("text/html") && typeof HTMLRewriter === "function") {
    return new HTMLRewriter()
      .on('meta[name="robots"]', {
        element(el) {
          el.setAttribute("content", "noindex, nofollow");
        },
      })
      .transform(secured);
  }
  return secured;
}

export function shouldSkipTrailingSlash(pathname: string): boolean {
  return (
    pathname === "/" ||
    pathname.startsWith("/api/") ||
    pathname.startsWith("/_serverFn/") ||
    pathname.startsWith("/assets/") ||
    pathname.startsWith("/images/") ||
    pathname.startsWith("/videos/") ||
    /\.[a-z0-9]{2,6}$/i.test(pathname)
  );
}

/**
 * Single-hop 301 redirect resolver: resolves legacy WordPress paths AND
 * canonical host/protocol/trailing-slash rules in ONE hop.
 */
export function resolveSingleHopRedirect(request: Request): Response | null {
  if (request.method !== "GET" && request.method !== "HEAD") return null;

  const url = new URL(request.url);
  const pathname = url.pathname.replace(/\/{2,}/g, "/") || "/";
  const isProdHost = PRODUCTION_HOSTS.has(url.hostname.toLowerCase());
  const targetOrigin = isProdHost ? `https://${CANONICAL_HOST}` : url.origin;

  const trimmedPath =
    pathname.endsWith("/") && pathname.length > 1 ? pathname.slice(0, -1) : pathname;
  const lowerTrimmed = trimmedPath.toLowerCase();
  if (
    SITEMAP_REDIRECTS.has(lowerTrimmed) ||
    /^\/wp-sitemap(?:-[a-z0-9_-]+)?\.xml$/i.test(lowerTrimmed)
  ) {
    return Response.redirect(`${targetOrigin}/sitemap.xml`, 301);
  }

  if (pathname.endsWith("/") && /\.[a-z0-9]{2,6}\/$/i.test(pathname)) {
    return Response.redirect(`${targetOrigin}${pathname.slice(0, -1)}${url.search}`, 301);
  }

  if (pathname === "/") {
    const pageId = url.searchParams.get("page_id")?.trim() || url.searchParams.get("p")?.trim();
    const target = pageId ? WP_SHORTLINK_MAP.get(pageId) : undefined;
    if (target) {
      return Response.redirect(`${targetOrigin}${target}`, 301);
    }
  }

  const skipTrailingSlash = shouldSkipTrailingSlash(pathname);
  const canonicalPath = !skipTrailingSlash && !pathname.endsWith("/") ? `${pathname}/` : pathname;
  const needsHostUpgrade =
    isProdHost && (url.hostname.toLowerCase() !== CANONICAL_HOST || url.protocol !== "https:");
  const needsPathChange = canonicalPath !== url.pathname;

  if (needsHostUpgrade || needsPathChange) {
    return Response.redirect(`${targetOrigin}${canonicalPath}${url.search}`, 301);
  }

  return null;
}

export async function handleVideoAssetRequest(
  request: Request,
  env: WorkerEnv,
): Promise<Response | null> {
  if (!env.ASSETS) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return null;

  const url = new URL(request.url);
  const assetReq =
    request.method === "HEAD" ? new Request(request.url, { method: "HEAD" }) : request;
  const assetRes = await env.ASSETS.fetch(assetReq);

  if (!assetRes.ok && assetRes.status !== 206) {
    const errHeaders = new Headers(assetRes.headers);
    applySecurityHeaderEntries(errHeaders, url.hostname);
    return new NativeResponse(assetRes.body, {
      status: assetRes.status,
      statusText: assetRes.statusText,
      headers: errHeaders,
    });
  }

  const baseHeaders = new Headers(assetRes.headers);
  baseHeaders.set("Accept-Ranges", "bytes");
  baseHeaders.set("Cache-Control", "public, max-age=31536000, immutable");
  if (!baseHeaders.has("Content-Type")) {
    baseHeaders.set("Content-Type", "video/mp4");
  }
  applySecurityHeaderEntries(baseHeaders, url.hostname);

  if (assetRes.status === 206) {
    if (request.method === "HEAD") {
      await assetRes.body?.cancel().catch(() => {});
      return new NativeResponse(null, { status: 206, headers: baseHeaders });
    }
    return new NativeResponse(assetRes.body, { status: 206, headers: baseHeaders });
  }

  const headerLen = Number.parseInt(baseHeaders.get("Content-Length") ?? "", 10);
  const manifestLen = VIDEO_SIZES.get(url.pathname);
  const totalLen =
    Number.isFinite(headerLen) && headerLen > 0
      ? headerLen
      : manifestLen && manifestLen > 0
        ? manifestLen
        : 0;

  if (totalLen > 0) {
    baseHeaders.set("Content-Length", String(totalLen));
  }

  if (request.method === "HEAD") {
    await assetRes.body?.cancel().catch(() => {});
    return new NativeResponse(null, { status: assetRes.status, headers: baseHeaders });
  }

  const wrapFullBody = (body: ReadableStream<Uint8Array> | null): BodyInit | null => {
    if (!body) return null;
    if (totalLen > 0 && typeof FixedLengthStream === "function") {
      return body.pipeThrough(new FixedLengthStream(totalLen));
    }
    return body;
  };

  const rangeHeader = request.headers.get("Range")?.trim();
  const ifRange = request.headers.get("If-Range")?.trim();
  const etag = baseHeaders.get("ETag")?.trim();
  const ifRangeMismatch = Boolean(ifRange && etag && ifRange !== etag);

  if (!rangeHeader || ifRangeMismatch || totalLen <= 0 || !assetRes.body) {
    return new NativeResponse(wrapFullBody(assetRes.body), { status: 200, headers: baseHeaders });
  }

  if (!/^bytes=/i.test(rangeHeader) || rangeHeader.includes(",")) {
    return new NativeResponse(wrapFullBody(assetRes.body), { status: 200, headers: baseHeaders });
  }

  const make416 = () => {
    const h = new Headers();
    h.set("Content-Range", `bytes */${totalLen}`);
    h.set("Content-Length", "0");
    applySecurityHeaderEntries(h, url.hostname);
    return new NativeResponse(null, { status: 416, headers: h });
  };

  const rangeMatch = rangeHeader.match(/^bytes=\s*(\d*)-(\d*)\s*$/i);
  if (!rangeMatch || (!rangeMatch[1] && !rangeMatch[2])) {
    await assetRes.body.cancel().catch(() => {});
    return make416();
  }

  const startStr = rangeMatch[1] ?? "";
  const endStr = rangeMatch[2] ?? "";
  let start = startStr ? Number.parseInt(startStr, 10) : 0;
  let end = endStr ? Number.parseInt(endStr, 10) : totalLen - 1;

  if (!startStr && endStr) {
    const suffixLen = Number.parseInt(endStr, 10);
    if (suffixLen <= 0) {
      await assetRes.body.cancel().catch(() => {});
      return make416();
    }
    start = Math.max(0, totalLen - suffixLen);
    end = totalLen - 1;
  }

  if (start < 0 || start >= totalLen || end < start) {
    await assetRes.body.cancel().catch(() => {});
    return make416();
  }
  end = Math.min(end, totalLen - 1);

  const sliceLength = end - start + 1;
  const reader = assetRes.body.getReader();
  let bytesSeen = 0;

  const slicedStream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          controller.close();
          return;
        }
        if (value.byteLength === 0) continue;

        const chunkStart = bytesSeen;
        const chunkEnd = bytesSeen + value.byteLength - 1;
        bytesSeen += value.byteLength;

        if (chunkEnd < start) continue;
        if (chunkStart > end) {
          await reader.cancel().catch(() => {});
          controller.close();
          return;
        }

        const relStart = Math.max(0, start - chunkStart);
        const relEnd = Math.min(value.byteLength, end - chunkStart + 1);
        controller.enqueue(value.subarray(relStart, relEnd));

        if (chunkEnd >= end) {
          await reader.cancel().catch(() => {});
          controller.close();
        }
        return;
      }
    },
    async cancel() {
      await reader.cancel().catch(() => {});
    },
  });

  const responseBody =
    typeof FixedLengthStream === "function"
      ? slicedStream.pipeThrough(new FixedLengthStream(sliceLength))
      : slicedStream;

  baseHeaders.set("Content-Range", `bytes ${start}-${end}/${totalLen}`);
  baseHeaders.set("Content-Length", String(sliceLength));
  return new NativeResponse(responseBody, { status: 206, headers: baseHeaders });
}

export function normalizeRouterRedirectResponse(response: Response, requestUrl: URL): Response {
  if (
    (response.status === 307 || response.status === 308) &&
    shouldSkipTrailingSlash(requestUrl.pathname)
  ) {
    const loc = response.headers.get("Location");
    if (loc) {
      try {
        const resolved = new URL(loc, requestUrl);
        if (
          resolved.origin === requestUrl.origin &&
          resolved.pathname === `${requestUrl.pathname}/`
        ) {
          void response.body?.cancel().catch(() => {});
          return new Response("Not Found", {
            status: 404,
            headers: { "Content-Type": "text/plain; charset=utf-8" },
          });
        }
      } catch {
        // Ignore unparseable Location header
      }
    }
  }
  return response;
}

const workerHandler = {
  async fetch(request: Request, env: WorkerEnv, _ctx: WorkerExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    const redirect = resolveSingleHopRedirect(request);
    if (redirect) return applySecurityHeaders(redirect, url.hostname);

    if (url.pathname.startsWith("/videos/")) {
      const videoRes = await handleVideoAssetRequest(request, env);
      if (videoRes) return videoRes;
    }

    const rawResponse = await startHandler.fetch(request);
    const response = normalizeRouterRedirectResponse(rawResponse, url);
    return applySecurityHeaders(response, url.hostname);
  },
};

export default Sentry.withSentry(
  () => ({
    dsn: ENV.VITE_SENTRY_DSN || undefined,
    enabled: Boolean(ENV.VITE_SENTRY_DSN),
    environment: ENV.VITE_APP_ENV || "development",
    sendDefaultPii: false,
    tracesSampleRate: 0.1,
  }),
  workerHandler,
);
