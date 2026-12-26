import { z } from "zod";
import { contactSubmissionInputShape, safeSourcePathSchema } from "../../convex/validators";

export const contactFormSchema = z.object({
  ...contactSubmissionInputShape,
  website_url: z.string().max(200).optional().default(""),
  formToken: z.string().max(512).optional(),
  sourcePath: safeSourcePathSchema.optional().default("/contact/"),
});
export type ContactFormValues = z.input<typeof contactFormSchema>;
