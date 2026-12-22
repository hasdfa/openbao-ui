import { z } from "zod";

export const roleTemplate = z.object({
  name: z.string(), // also the policy + group name
  description: z.string(),
  color: z.string(), // a LABEL_COLORS token (see components/label-editor)
  policy: z.string(), // ACL policy HCL
});
export type RoleTemplate = z.infer<typeof roleTemplate>;
