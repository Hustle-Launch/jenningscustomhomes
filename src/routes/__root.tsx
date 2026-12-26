import { type QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  HeadContent,
  Link,
  Outlet,
  Scripts,
} from "@tanstack/react-router";
import type { ReactNode } from "react";
import { ObservabilityProvider } from "@/components/ObservabilityProvider";
import { getGlobalJsonLd, serializeJsonLd } from "@/lib/seo";
import appCss from "@/styles/app.css?url";

interface RouterContext {
  queryClient: QueryClient;
}

const globalJsonLd = serializeJsonLd(getGlobalJsonLd());

function NotFoundView() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#fafafa] px-6 py-24 text-center">
      <title>Page not found – Jennings Custom Homes</title>
      <meta name="robots" content="noindex, nofollow" />
      <img
        src="/images/JCH-Logo.svg"
        alt="Jennings Custom Homes"
        width={2312}
        height={1048}
        className="mb-8 h-auto w-56"
      />
      <h1 className="font-serif text-3xl font-normal text-[#383838]">
        The page can&rsquo;t be found.
      </h1>
      <p className="mt-3 max-w-md text-[#54595f]">
        It looks like nothing was found at this location. Return to our homepage or call us at{" "}
        <a href="tel:+18287432307" className="font-medium text-[#00539B] underline">
          828-743-2307
        </a>
        .
      </p>
      <Link
        to="/"
        className="mt-6 inline-flex min-h-[44px] items-center justify-center bg-[#D27E27] px-8 py-3 text-base font-bold text-white no-underline hover:bg-[#693F12]"
      >
        Back to Home
      </Link>
    </div>
  );
}

export const Route = createRootRouteWithContext<RouterContext>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { name: "theme-color", content: "#00539B" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/images/favicon.png" },
      { rel: "apple-touch-icon", href: "/images/favicon.png" },
    ],
  }),
  notFoundComponent: NotFoundView,
  shellComponent: RootDocument,
  component: RootComponent,
});

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  return (
    <QueryClientProvider client={queryClient}>
      <ObservabilityProvider />
      <Outlet />
    </QueryClientProvider>
  );
}

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
        <script
          type="application/ld+json"
          // biome-ignore lint/security/noDangerouslySetInnerHtml: \u003c-escaped deterministic global SAB JSON-LD
          dangerouslySetInnerHTML={{ __html: globalJsonLd }}
        />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}
