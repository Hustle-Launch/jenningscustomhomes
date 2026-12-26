import { ConvexError, v } from "convex/values";
import { zCustomMutation, zid } from "convex-helpers/server/zod4";
import { z } from "zod";
import { mutation } from "./_generated/server";
import { contactSubmissionInputShape, safeSourcePathSchema } from "./validators";

declare const process: { env: Record<string, string | undefined> };

const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_MAX_SUBMISSIONS = 5;

function constantTimeEqual(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  let diff = provided.length ^ expected.length;
  for (let i = 0; i < expected.length; i++) {
    diff |= (provided.charCodeAt(i) || 0) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

const protectedMutation = zCustomMutation(mutation, {
  args: { ingestSecret: v.string() },
  input: async (_ctx, args) => {
    const expected = process.env.CONVEX_INGEST_SECRET;
    if (!expected || !constantTimeEqual(args.ingestSecret, expected)) {
      throw new ConvexError({ code: "UNAUTHORIZED", message: "Invalid ingest secret" });
    }
    return { ctx: {}, args: {} };
  },
});

export const createContactSubmission = protectedMutation({
  args: {
    ...contactSubmissionInputShape,
    sourcePath: safeSourcePathSchema,
    ipHash: z.string().max(128),
    userAgent: z.string().max(512).optional(),
    isTest: z.boolean(),
  },
  handler: async (ctx, args) => {
    const windowStart = Date.now() - RATE_LIMIT_WINDOW_MS;
    const recent = await ctx.db
      .query("contactSubmissions")
      .withIndex("by_ipHash", (q) => q.eq("ipHash", args.ipHash).gte("_creationTime", windowStart))
      .take(RATE_LIMIT_MAX_SUBMISSIONS);

    if (recent.length >= RATE_LIMIT_MAX_SUBMISSIONS) {
      throw new ConvexError({
        code: "RATE_LIMITED",
        message: "Too many submissions. Please wait a few minutes or call 828-743-2307.",
      });
    }

    return await ctx.db.insert("contactSubmissions", {
      name: args.name,
      email: args.email,
      phone: args.phone,
      message: args.message,
      sourcePath: args.sourcePath,
      status: "new",
      emailStatus: "pending",
      isTest: args.isTest,
      ipHash: args.ipHash,
      userAgent: args.userAgent,
    });
  },
});

export const updateEmailDeliveryStatus = protectedMutation({
  args: {
    id: zid("contactSubmissions"),
    emailStatus: z.enum(["sent", "failed"]),
    resendMessageId: z.string().max(128).optional(),
    emailError: z.string().max(500).optional(),
  },
  handler: async (ctx, args) => {
    const normalized = ctx.db.normalizeId("contactSubmissions", args.id);
    if (!normalized) {
      throw new ConvexError({ code: "INVALID_ID", message: "ID does not match table" });
    }
    await ctx.db.patch("contactSubmissions", normalized, {
      emailStatus: args.emailStatus,
      resendMessageId: args.resendMessageId,
      emailError: args.emailError,
    });
  },
});
