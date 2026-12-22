import { z } from "zod";

import { safeAuthMount, safeBaoName } from "@/lib/oidc-domains";
import { accessLevel, envSelector } from "@/lib/schemas/access-role";

const baoName = z.string().refine((name) => safeBaoName(name) !== null, "is not a valid name");

/**
 * A machine identity for a project: one AppRole per environment, each bound to a
 * scoped policy. Non-secret definition only: z.object drops fields not listed
 * here at every level, so a secret_id sent by mistake is never stored.
 */
export const projectCredential = z.object({
  project: baoName, // client name (also the role/policy prefix), e.g. "backend"
  level: accessLevel, // viewer = read-only, editor = read/write
  env: envSelector,
  // approle auth mount
  mount: z.string().min(1).refine((mount) => safeAuthMount(mount) !== null, "is not a valid auth mount"),
  ttl: z.string().optional(), // token_ttl, e.g. "1h"
  paths: z.array(z.string()), // env-relative secret paths this client may access
  roles: z.array(z.object({ env: z.string(), role: baoName, policy: baoName })), // materialized per env
  createdAt: z.number(),
});
export type ProjectCredential = z.infer<typeof projectCredential>;
