import { z } from "zod";

export const DecisionInputSchema = z
  .object({
    decision: z.enum(["APPROVED", "REJECTED"]),
    comment: z.string().trim().optional(),
  })
  .superRefine((input, context) => {
    if (input.decision === "REJECTED" && !input.comment) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["comment"],
        message: "rejection comment required",
      });
    }
  });

export type DecisionInput = z.infer<typeof DecisionInputSchema>;
