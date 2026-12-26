import { describe, expect, test } from "bun:test";
import { resolveEmailDeliveryTarget } from "../src/lib/env.server";
import {
  canonicalizeClientIp,
  escapeEmailHtml,
  sanitizeHeaderLine,
  signFormToken,
  verifyFormToken,
} from "../src/lib/form-crypto";
import { contactFormSchema } from "../src/lib/forms";
import { applySecurityHeaders, resolveSingleHopRedirect } from "../src/server";

describe("Jennings form security & fail-closed routing", () => {
  test("Fail-closed email delivery: NEVER delivers to client outside full 4-gate production", () => {
    const baseEnv = {
      appEnv: "preview" as const,
      formDeliveryMode: "test" as const,
      clientRecipientEmail: "sam@jenningscustomhomes.com",
      testRecipientEmail: "qa-test@example.com",
    };

    // Preview host routes to developer test inbox
    const previewRes = resolveEmailDeliveryTarget(
      "https://jenningscustomhomes-com.freedom-da2.workers.dev/contact/",
      baseEnv,
    );
    expect(previewRes.to).toBe("qa-test@example.com");
    expect(previewRes.isTest).toBe(true);
    expect(previewRes.subjectPrefix).toBe("[TEST] ");

    // Gate 1 fail: non-production appEnv on prod host -> test inbox
    const gate1Fail = resolveEmailDeliveryTarget("https://www.jenningscustomhomes.com/contact/", {
      ...baseEnv,
      appEnv: "preview",
      formDeliveryMode: "production",
    });
    expect(gate1Fail.to).toBe("qa-test@example.com");
    expect(gate1Fail.isTest).toBe(true);

    // Gate 2 fail: non-production formDeliveryMode on prod host -> test inbox
    const gate2Fail = resolveEmailDeliveryTarget("https://www.jenningscustomhomes.com/contact/", {
      ...baseEnv,
      appEnv: "production",
      formDeliveryMode: "test",
    });
    expect(gate2Fail.to).toBe("qa-test@example.com");
    expect(gate2Fail.isTest).toBe(true);

    // Gate 3 fail: http: or non-standard port on prod host -> test inbox
    const gate3Http = resolveEmailDeliveryTarget("http://www.jenningscustomhomes.com/contact/", {
      ...baseEnv,
      appEnv: "production",
      formDeliveryMode: "production",
    });
    expect(gate3Http.to).toBe("qa-test@example.com");
    expect(gate3Http.isTest).toBe(true);

    const gate3Port = resolveEmailDeliveryTarget(
      "https://www.jenningscustomhomes.com:8443/contact/",
      {
        ...baseEnv,
        appEnv: "production",
        formDeliveryMode: "production",
      },
    );
    expect(gate3Port.to).toBe("qa-test@example.com");
    expect(gate3Port.isTest).toBe(true);

    // Gate 4 fail: workers.dev host even when appEnv & formDeliveryMode are production -> test inbox
    const spoofedHost = resolveEmailDeliveryTarget(
      "https://jenningscustomhomes-com.freedom-da2.workers.dev/contact/",
      { ...baseEnv, appEnv: "production", formDeliveryMode: "production" },
    );
    expect(spoofedHost.to).toBe("qa-test@example.com");
    expect(spoofedHost.isTest).toBe(true);

    // All 4 gates pass -> client recipient
    const prodRes = resolveEmailDeliveryTarget("https://www.jenningscustomhomes.com/contact/", {
      ...baseEnv,
      appEnv: "production",
      formDeliveryMode: "production",
    });
    expect(prodRes.to).toBe("sam@jenningscustomhomes.com");
    expect(prodRes.isTest).toBe(false);
    expect(prodRes.subjectPrefix).toBe("");

    // Missing test inbox outside production fails closed
    expect(() =>
      resolveEmailDeliveryTarget("https://jenningscustomhomes-com.freedom-da2.workers.dev/", {
        ...baseEnv,
        testRecipientEmail: "",
      }),
    ).toThrow();

    // Test inbox matching client inbox (case-insensitive) fails closed
    expect(() =>
      resolveEmailDeliveryTarget("https://jenningscustomhomes-com.freedom-da2.workers.dev/", {
        ...baseEnv,
        testRecipientEmail: "SAM@JenningsCustomHomes.com",
      }),
    ).toThrow();
  });

  test("HMAC form token enforces dwell time, IP binding, form ID, signature integrity, and expiry", async () => {
    const secret = "a".repeat(48);
    const issued = Date.now() - 5000;
    const tok = await signFormToken(secret, "contact", issued, "ip-a");

    expect((await verifyFormToken(secret, tok, "contact", Date.now(), "ip-a")).ok).toBe(true);
    expect((await verifyFormToken(secret, tok, "contact", Date.now(), "ip-b")).ok).toBe(false);
    expect((await verifyFormToken(secret, tok, "other-form", Date.now(), "ip-a")).ok).toBe(false);
    expect((await verifyFormToken(secret, `${tok}tamper`, "contact", Date.now(), "ip-a")).ok).toBe(
      false,
    );
    expect((await verifyFormToken(secret, tok, "contact", issued + 500, "ip-a")).ok).toBe(false);
    expect(
      (await verifyFormToken(secret, tok, "contact", issued + 3 * 60 * 60 * 1000, "ip-a")).ok,
    ).toBe(false);
  });

  test("Zod contact schema sanitizes control chars and validates email", () => {
    const ok = contactFormSchema.safeParse({
      name: "Jane\r\nDoe",
      email: "  Jane@Example.COM ",
      phone: "828-555-0100",
      message: "Interested in a custom home near Cashiers.",
      sourcePath: "/contact/",
    });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.name).toBe("Jane Doe");
      expect(ok.data.email).toBe("jane@example.com");
    }

    const badEmail = contactFormSchema.safeParse({ email: "not-an-email" });
    expect(badEmail.success).toBe(false);
  });

  test("HTML escaping, header sanitization & IP canonicalization", () => {
    expect(escapeEmailHtml("<script>\"test\"&'x'</script>")).toBe(
      "&lt;script&gt;&quot;test&quot;&amp;&#39;x&#39;&lt;/script&gt;",
    );
    expect(sanitizeHeaderLine("Hello\r\nBcc: evil@example.com")).toBe(
      "Hello Bcc: evil@example.com",
    );
    expect(canonicalizeClientIp("::ffff:192.0.2.1")).toBe("192.0.2.1");
    expect(canonicalizeClientIp("2001:db8:abcd:0012:1:2:3:4")).toBe("2001:0db8:abcd:0012::/64");
  });

  test("Single-hop 301 canonical redirects and preview noindex header", () => {
    const r1 = resolveSingleHopRedirect(new Request("http://jenningscustomhomes.com/about"));
    expect(r1?.status).toBe(301);
    expect(r1?.headers.get("Location")).toBe("https://www.jenningscustomhomes.com/about/");

    const r2 = resolveSingleHopRedirect(
      new Request("https://www.jenningscustomhomes.com/wp-sitemap.xml"),
    );
    expect(r2?.status).toBe(301);
    expect(r2?.headers.get("Location")).toBe("https://www.jenningscustomhomes.com/sitemap.xml");

    const r3 = resolveSingleHopRedirect(new Request("https://www.jenningscustomhomes.com/?p=236"));
    expect(r3?.status).toBe(301);
    expect(r3?.headers.get("Location")).toBe("https://www.jenningscustomhomes.com/about/");

    const secured = applySecurityHeaders(
      new Response("ok"),
      "jenningscustomhomes-com.freedom-da2.workers.dev",
    );
    expect(secured.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    expect(secured.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });
});
