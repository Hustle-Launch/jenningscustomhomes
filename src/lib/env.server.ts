import { ENV } from "varlock/env";

const PRODUCTION_HOSTS = new Set(["www.jenningscustomhomes.com", "jenningscustomhomes.com"]);

export interface ServerRuntimeEnv {
  appEnv: "development" | "preview" | "production";
  siteUrl: string;
  sentryDsn?: string;
  posthogKey?: string;
  formDeliveryMode: "test" | "production";
  clientRecipientEmail: string;
  resendFromEmail: string;
  convexUrl?: string;
  convexIngestSecret?: string;
  formHmacSecret?: string;
  resendApiKey?: string;
  testRecipientEmail?: string;
}

function cleanStr(val: string | undefined): string | undefined {
  const trimmed = val?.trim();
  return trimmed ? trimmed : undefined;
}

/**
 * Read server-only Varlock environment variables strictly inside request handlers
 * (never at module top level on Cloudflare Workers).
 */
export function getServerEnv(): ServerRuntimeEnv {
  return {
    appEnv: (cleanStr(ENV.VITE_APP_ENV) ?? "development") as
      | "development"
      | "preview"
      | "production",
    siteUrl: cleanStr(ENV.VITE_SITE_URL) ?? "https://www.jenningscustomhomes.com",
    sentryDsn: cleanStr(ENV.VITE_SENTRY_DSN),
    posthogKey: cleanStr(ENV.VITE_POSTHOG_KEY),
    formDeliveryMode: cleanStr(ENV.FORM_DELIVERY_MODE) === "production" ? "production" : "test",
    clientRecipientEmail: cleanStr(ENV.CLIENT_RECIPIENT_EMAIL) ?? "sam@jenningscustomhomes.com",
    resendFromEmail: cleanStr(ENV.RESEND_FROM_EMAIL) ?? "notify@uncap.us",
    convexUrl: cleanStr(ENV.CONVEX_URL),
    convexIngestSecret: cleanStr(ENV.CONVEX_INGEST_SECRET),
    formHmacSecret: cleanStr(ENV.FORM_HMAC_SECRET),
    resendApiKey: cleanStr(ENV.RESEND_API_KEY),
    testRecipientEmail: cleanStr(ENV.TEST_RECIPIENT_EMAIL),
  };
}

/**
 * Fail-closed email recipient router:
 * NEVER delivers to the client unless ALL FOUR gates hold:
 * 1. `env.appEnv === "production"`
 * 2. `env.formDeliveryMode === "production"`
 * 3. `parsed.protocol === "https:"` and standard port (`parsed.port === ""`)
 * 4. `PRODUCTION_HOSTS.has(parsed.hostname.toLowerCase())`
 *
 * Outside production, throws if `testRecipientEmail` is missing or matches `clientRecipientEmail`.
 */
export function resolveEmailDeliveryTarget(
  requestUrl: string,
  env: Pick<
    ServerRuntimeEnv,
    "appEnv" | "formDeliveryMode" | "clientRecipientEmail" | "testRecipientEmail"
  >,
): { to: string; isTest: boolean; subjectPrefix: string } {
  let isProdOrigin = false;
  try {
    const parsed = new URL(requestUrl);
    isProdOrigin =
      parsed.protocol === "https:" &&
      parsed.port === "" &&
      PRODUCTION_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    isProdOrigin = false;
  }

  const clientEmail = env.clientRecipientEmail.trim();
  const testEmail = env.testRecipientEmail?.trim() ?? "";

  const allowProductionDelivery =
    env.appEnv === "production" && env.formDeliveryMode === "production" && isProdOrigin;

  if (allowProductionDelivery) {
    if (!clientEmail) {
      throw new Error("CLIENT_RECIPIENT_EMAIL must be configured for production form delivery");
    }
    return {
      to: clientEmail,
      isTest: false,
      subjectPrefix: "",
    };
  }

  if (!testEmail) {
    throw new Error("TEST_RECIPIENT_EMAIL must be configured for non-production form delivery");
  }
  if (clientEmail && testEmail.toLowerCase() === clientEmail.toLowerCase()) {
    throw new Error("TEST_RECIPIENT_EMAIL must not equal CLIENT_RECIPIENT_EMAIL");
  }

  return {
    to: testEmail,
    isTest: true,
    subjectPrefix: "[TEST] ",
  };
}
