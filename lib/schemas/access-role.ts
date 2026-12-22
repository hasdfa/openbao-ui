import { z } from "zod";

export const accessLevel = z.enum(["viewer", "editor", "admin"]);

/** Environments a role covers: explicit KV mounts, or env folders inside one mount. */
export const envSelector = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("mounts"), mounts: z.array(z.string()) }), // no trailing slash
  z.object({ kind: z.literal("folders"), mount: z.string(), folders: z.array(z.string()) }),
]);
export type EnvSelector = z.infer<typeof envSelector>;

export const accessRole = z.object({
  name: z.string(), // also the policy + identity group name
  description: z.string().optional(),
  level: accessLevel,
  env: envSelector,
  paths: z.array(z.string()), // env-relative secret paths this role may access
});
export type AccessRole = z.infer<typeof accessRole>;
