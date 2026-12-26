import { z } from "zod";

export const SAFE_SOURCE_PATH_REGEX = /^\/(?!\/)[A-Za-z0-9/_-]{0,255}$/;

function isDisallowedControlCode(code: number): boolean {
  return (
    code <= 0x1f ||
    code === 0x7f ||
    (code >= 0x80 && code <= 0x9f) ||
    code === 0x2028 ||
    code === 0x2029 ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2066 && code <= 0x2069)
  );
}

function stripControlChars(input: string): string {
  let out = "";
  let prevSpace = false;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (isDisallowedControlCode(code)) {
      if (!prevSpace) {
        out += " ";
        prevSpace = true;
      }
    } else {
      out += input[i];
      prevSpace = false;
    }
  }
  return out.trim();
}

function stripNonPrintablePreservingNewlines(input: string): string {
  const normalized = input.replace(/\r\n|\r/g, "\n");
  let out = "";
  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i);
    if (code === 0x09 || code === 0x0a || !isDisallowedControlCode(code)) {
      out += normalized[i];
    }
  }
  return out.trim();
}

export const safeSourcePathSchema = z
  .string()
  .max(512)
  .transform(stripControlChars)
  .pipe(z.string().regex(SAFE_SOURCE_PATH_REGEX, "Invalid source path"));

export const contactSubmissionInputShape = {
  name: z
    .string()
    .max(512)
    .transform(stripControlChars)
    .pipe(z.string().max(120, "Name is too long"))
    .optional(),
  email: z
    .string()
    .max(512)
    .transform((s) => stripControlChars(s).toLowerCase())
    .pipe(z.email("Please enter a valid email address").max(254)),
  phone: z
    .string()
    .max(128)
    .transform(stripControlChars)
    .pipe(z.string().max(32, "Phone number is too long"))
    .optional(),
  message: z
    .string()
    .max(10000)
    .transform(stripNonPrintablePreservingNewlines)
    .pipe(z.string().max(4000, "Message is too long"))
    .optional(),
};

export const contactSubmissionInputSchema = z.object(contactSubmissionInputShape);
export type ContactSubmissionInput = z.infer<typeof contactSubmissionInputSchema>;

export const submissionMetadataShape = {
  sourcePath: safeSourcePathSchema,
  status: z.enum(["new", "reviewed"]).default("new"),
  emailStatus: z.enum(["pending", "sent", "failed"]).default("pending"),
  resendMessageId: z.string().max(128).optional(),
  emailError: z.string().max(500).optional(),
  isTest: z.boolean().default(false),
  ipHash: z.string().max(128),
  userAgent: z.string().max(512).optional(),
};

export const contactSubmissionRecordShape = {
  ...contactSubmissionInputShape,
  ...submissionMetadataShape,
};
