import * as Sentry from "@sentry/cloudflare";
import { createServerFn } from "@tanstack/react-start";
import { getRequest, setResponseHeader, setResponseStatus } from "@tanstack/react-start/server";
import { ConvexHttpClient } from "convex/browser";
import { ConvexError } from "convex/values";
import { Resend } from "resend";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { getServerEnv, resolveEmailDeliveryTarget } from "./env.server";
import {
  canonicalizeClientIp,
  escapeEmailHtml,
  hmacSha256Hex,
  sanitizeHeaderLine,
  signFormToken,
  verifyFormToken,
} from "./form-crypto";
import { contactFormSchema } from "./forms";

const ALLOWED_FORM_IDS = new Set(["contact"]);

async function computeSaltedIpHash(
  request: Request,
  secret: string,
  scope: string,
): Promise<string> {
  const ip = canonicalizeClientIp(request.headers.get("CF-Connecting-IP"));
  return hmacSha256Hex(secret, `ip-hash:${scope}:${ip}`);
}

function createWorkerConvexClient(convexUrl: string): ConvexHttpClient {
  return new ConvexHttpClient(convexUrl, {
    fetch: (async (...args: Parameters<typeof fetch>) => {
      const [input, init] = args;
      const signal = init?.signal ?? AbortSignal.timeout(10_000);
      return globalThis.fetch(input, { ...init, signal });
    }) as typeof fetch,
  });
}

function isRateLimitConvexError(err: unknown): boolean {
  if (err instanceof ConvexError) {
    const data = err.data as { code?: string } | undefined;
    return data?.code === "RATE_LIMITED";
  }
  return false;
}

function isHoneypotTripped(raw: unknown): boolean {
  if (!raw || typeof raw !== "object") return false;
  const val = (raw as { website_url?: unknown }).website_url;
  return typeof val === "string" && val.trim().length > 0;
}

export const issueFormToken = createServerFn({ method: "GET" })
  .validator((data: { formId?: unknown }) => {
    const raw = typeof data?.formId === "string" ? data.formId.trim() : "contact";
    return { formId: ALLOWED_FORM_IDS.has(raw) ? raw : "contact" };
  })
  .handler(async ({ data }) => {
    setResponseHeader("Cache-Control", "private, no-store");
    try {
      const request = getRequest();
      const env = getServerEnv();
      const secret = env.formHmacSecret;
      if (!secret) {
        return { token: undefined };
      }
      const ipBinding = await computeSaltedIpHash(request, secret, `tok:${data.formId}`);
      const token = await signFormToken(secret, data.formId, Date.now(), ipBinding);
      return { token };
    } catch (err) {
      Sentry.captureException(err);
      return { token: undefined };
    }
  });

export const submitContactForm = createServerFn({ method: "POST" })
  .validator((raw: unknown) => raw)
  .handler(async ({ data }) => {
    // Check off-screen honeypot BEFORE Zod parsing so bots get a silent fake 200
    if (isHoneypotTripped(data)) {
      return {
        ok: true,
        message: "Thank you! Your inquiry has been received.",
        redirectTo: "/thank-you/",
      };
    }

    const request = getRequest();
    const parsed = contactFormSchema.safeParse(data);
    if (!parsed.success) {
      setResponseStatus(400);
      const fieldErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "form");
        if (!fieldErrors[key]) fieldErrors[key] = issue.message;
      }
      return { ok: false, message: "Please check the highlighted fields.", fieldErrors };
    }

    const input = parsed.data;

    let env: ReturnType<typeof getServerEnv>;
    let delivery: { to: string; isTest: boolean; subjectPrefix: string };
    let convex: ConvexHttpClient;
    try {
      env = getServerEnv();
      if (!env.formHmacSecret || !env.convexUrl || !env.convexIngestSecret || !env.resendApiKey) {
        setResponseStatus(503);
        return {
          ok: false,
          message:
            "Form delivery is temporarily unavailable. Please call us directly at 828-743-2307.",
        };
      }
      delivery = resolveEmailDeliveryTarget(request.url, env);
      convex = createWorkerConvexClient(env.convexUrl);
    } catch (err) {
      Sentry.captureException(err);
      setResponseStatus(503);
      return {
        ok: false,
        message:
          "Form delivery is temporarily unavailable. Please call us directly at 828-743-2307.",
      };
    }

    const ipBinding = await computeSaltedIpHash(request, env.formHmacSecret, "tok:contact");
    const tokenCheck = await verifyFormToken(
      env.formHmacSecret,
      input.formToken,
      "contact",
      Date.now(),
      ipBinding,
    );
    if (!tokenCheck.ok) {
      setResponseStatus(400);
      return { ok: false, message: tokenCheck.reason ?? "Invalid form session." };
    }

    const ipHash = await computeSaltedIpHash(request, env.formHmacSecret, "contact");
    const userAgent = request.headers.get("User-Agent")?.slice(0, 512) ?? undefined;

    let submissionId: Id<"contactSubmissions">;
    try {
      submissionId = await convex.mutation(api.submissions.createContactSubmission, {
        ingestSecret: env.convexIngestSecret,
        name: input.name || undefined,
        email: input.email,
        phone: input.phone || undefined,
        message: input.message || undefined,
        sourcePath: input.sourcePath || "/contact/",
        ipHash,
        userAgent,
        isTest: delivery.isTest,
      });
    } catch (err) {
      if (isRateLimitConvexError(err)) {
        setResponseStatus(429);
        return {
          ok: false,
          message:
            "Too many submissions from your connection. Please wait 15 minutes or call 828-743-2307.",
        };
      }
      Sentry.captureException(err);
      setResponseStatus(500);
      console.error("[contact-form] Convex persist failed", err);
      return {
        ok: false,
        message: "We could not save your inquiry right now. Please call 828-743-2307.",
      };
    }

    const senderLabel = input.name || input.email;
    const subject = sanitizeHeaderLine(
      `${delivery.subjectPrefix}New Inquiry from ${senderLabel} — Jennings Custom Homes`,
    );
    const safeName = escapeEmailHtml(input.name || "Not provided");
    const safeEmail = escapeEmailHtml(input.email);
    const safePhone = escapeEmailHtml(input.phone || "Not provided");
    const safeMessageHtml = escapeEmailHtml(input.message || "Not provided").replace(/\n/g, "<br>");

    let emailMessageId: string | undefined;
    let deliveryFailed = false;
    let deliveryErrorMsg = "";

    try {
      const resend = new Resend(env.resendApiKey);
      const { data: emailData, error: emailError } = await resend.emails.send(
        {
          from: `Jennings Custom Homes <${env.resendFromEmail}>`,
          to: [delivery.to],
          replyTo: input.email,
          subject,
          text: [
            `${delivery.subjectPrefix}New Website Inquiry — Jennings Custom Homes`,
            `Name: ${input.name || "Not provided"}`,
            `Email: ${input.email}`,
            `Phone: ${input.phone || "Not provided"}`,
            "",
            "Message:",
            input.message || "Not provided",
            "",
            `Source: ${input.sourcePath || "/contact/"}`,
          ].join("\n"),
          html: [
            `<h2>${escapeEmailHtml(delivery.subjectPrefix)}New Website Inquiry</h2>`,
            `<p><strong>Name:</strong> ${safeName}</p>`,
            `<p><strong>Email:</strong> ${safeEmail}</p>`,
            `<p><strong>Phone:</strong> ${safePhone}</p>`,
            "<h3>Message</h3>",
            `<p>${safeMessageHtml}</p>`,
            "<hr>",
            `<p style="color:#666;font-size:12px;">Submitted via jenningscustomhomes.com (${escapeEmailHtml(input.sourcePath || "/contact/")})</p>`,
          ].join("\n"),
        },
        {
          idempotencyKey: `jch-contact-${submissionId}`,
          signal: AbortSignal.timeout(10_000),
        } as Parameters<Resend["emails"]["send"]>[1],
      );

      if (emailError || !emailData?.id) {
        deliveryFailed = true;
        deliveryErrorMsg = (
          emailError?.message?.trim() ||
          emailError?.name?.trim() ||
          "Resend delivery failed"
        ).slice(0, 500);
      } else {
        emailMessageId = emailData.id.slice(0, 128);
      }
    } catch (err) {
      Sentry.captureException(err);
      deliveryFailed = true;
      deliveryErrorMsg = (
        (err instanceof Error ? err.message.trim() : "") || "Resend transport error"
      ).slice(0, 500);
    }

    if (deliveryFailed) {
      console.error("[contact-form] Resend error", deliveryErrorMsg);
      Sentry.captureMessage(`[contact-form] Resend delivery failed: ${deliveryErrorMsg}`, "error");
      try {
        await convex.mutation(api.submissions.updateEmailDeliveryStatus, {
          ingestSecret: env.convexIngestSecret,
          id: submissionId,
          emailStatus: "failed",
          emailError: deliveryErrorMsg,
        });
      } catch (patchErr) {
        Sentry.captureException(patchErr);
      }
      setResponseStatus(502);
      return {
        ok: false,
        message:
          "Your inquiry was saved, but email notification failed. Please call 828-743-2307 for immediate assistance.",
      };
    }

    try {
      await convex.mutation(api.submissions.updateEmailDeliveryStatus, {
        ingestSecret: env.convexIngestSecret,
        id: submissionId,
        emailStatus: "sent",
        resendMessageId: emailMessageId,
      });
    } catch (patchErr) {
      Sentry.captureException(patchErr);
      console.error("[contact-form] Status patch failed after send", patchErr);
    }

    return {
      ok: true,
      message: "Thank you! Your inquiry has been received. We will be in touch shortly.",
      redirectTo: "/thank-you/",
    };
  });
