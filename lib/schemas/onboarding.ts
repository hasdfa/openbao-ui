import { z } from "zod";

export const onboarding = z.object({
  dismissed: z.boolean().optional(),
  steps: z.record(z.string(), z.boolean()).optional(),
});
