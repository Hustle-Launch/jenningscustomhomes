import { useRouter } from "@tanstack/react-router";
import { createClientOnlyFn } from "@tanstack/react-start";
import { useEffect } from "react";

let initialized = false;

const bootClientObservability = createClientOnlyFn(async () => {
  if (initialized) return;
  initialized = true;
  try {
    const { clientEnv, isPostHogEnabled, isSentryEnabled } = await import("@/lib/env.client");

    if (isSentryEnabled() && clientEnv.sentryDsn) {
      void import("@sentry/react")
        .then((Sentry) => {
          Sentry.init({
            dsn: clientEnv.sentryDsn,
            environment: clientEnv.appEnv,
            sendDefaultPii: false,
            tracesSampleRate: 0.1,
            replaysSessionSampleRate: 0,
            replaysOnErrorSampleRate: 0,
          });
        })
        .catch(() => {});
    }

    if (isPostHogEnabled() && clientEnv.posthogKey) {
      void import("posthog-js")
        .then(({ default: posthog }) => {
          posthog.init(clientEnv.posthogKey!, {
            api_host: clientEnv.posthogHost,
            person_profiles: "identified_only",
            capture_pageview: false,
            capture_pageleave: true,
            disable_session_recording: true,
            disable_external_dependency_loading: true,
            disable_surveys: true,
            autocapture: false,
          });
          (window as { posthog?: typeof posthog }).posthog = posthog;
          posthog.capture("$pageview", { $current_url: window.location.href });
        })
        .catch(() => {});
    }
  } catch {
    // Never let deferred observability bootstrap trigger an unhandled rejection
  }
});

/**
 * Client-only, deferred observability bootstrapper.
 * Defers `@sentry/react` (no Replay) and `posthog-js` dynamic imports until after
 * window load / `requestIdleCallback` so Lighthouse Mobile TBT stays unaffected.
 */
export function ObservabilityProvider() {
  const router = useRouter();

  useEffect(() => {
    if (typeof window === "undefined" || initialized) return;
    let idleHandle: number | undefined;
    let timeoutHandle: ReturnType<typeof globalThis.setTimeout> | undefined;

    const schedule = () => {
      timeoutHandle = globalThis.setTimeout(() => {
        if ("requestIdleCallback" in window) {
          idleHandle = (
            window as Window & {
              requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => number;
            }
          ).requestIdleCallback(
            () => {
              void bootClientObservability();
            },
            { timeout: 4000 },
          );
        } else {
          void bootClientObservability();
        }
      }, 2500);
    };

    if (document.readyState === "complete") {
      schedule();
    } else {
      window.addEventListener("load", schedule, { once: true });
    }

    return () => {
      window.removeEventListener("load", schedule);
      if (idleHandle !== undefined && "cancelIdleCallback" in window) {
        (window as Window & { cancelIdleCallback: (id: number) => void }).cancelIdleCallback(
          idleHandle,
        );
      }
      if (timeoutHandle !== undefined) {
        globalThis.clearTimeout(timeoutHandle);
      }
    };
  }, []);

  // Track TanStack Router client-side path navigations once PostHog is ready
  useEffect(() => {
    if (typeof window === "undefined") return;
    return router.subscribe("onResolved", (event) => {
      if (!event.pathChanged) return;
      const ph = (
        window as {
          posthog?: { capture?: (event: string, props?: Record<string, unknown>) => void };
        }
      ).posthog;
      ph?.capture?.("$pageview", { $current_url: window.location.href });
    });
  }, [router]);

  return null;
}
