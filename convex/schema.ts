import { defineSchema, defineTable } from "convex/server";
import { zodOutputToConvexFields } from "convex-helpers/server/zod4";
import { contactSubmissionRecordShape } from "./validators";

export default defineSchema({
  contactSubmissions: defineTable(zodOutputToConvexFields(contactSubmissionRecordShape))
    .index("by_status", ["status"])
    .index("by_emailStatus", ["emailStatus"])
    .index("by_email", ["email"])
    .index("by_ipHash", ["ipHash"]),
});
