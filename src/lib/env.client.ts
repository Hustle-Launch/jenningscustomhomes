import { ENV } from "varlock/env";

export const clientEnv = {
  appEnv: (ENV.VITE_APP_ENV ?? "development") as "development" | "preview" | "production",
  siteUrl: ENV.VITE_SITE_URL ?? "https://www.jenningscustomhomes.com",
  sentryDsn: ENV.VITE_SENTRY_DSN || undefined,
  posthogKey: ENV.VITE_POSTHOG_KEY || undefined,
  posthogHost: ENV.VITE_POSTHOG_HOST || "https://us.i.posthog.com",
} as const;

export function isSentryEnabled(): boolean {
  return Boolean(clientEnv.sentryDsn?.startsWith("https://"));
}

export function isPostHogEnabled(): boolean {
  return Boolean(clientEnv.posthogKey && /^phc_[A-Za-z0-9_-]{10,}$/.test(clientEnv.posthogKey));
}
