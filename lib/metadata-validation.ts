import type { AccessRole, EnvSelector } from "@/lib/access-roles";
import { safeAuthMount, safeBaoName } from "@/lib/oidc-domains";
import type { ProjectCredential } from "@/lib/project-credentials";
import { isJsonObject } from "@/lib/request-body";
import type { RoleTemplate } from "@/lib/role-defaults";

export function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function envSelector(value: unknown): EnvSelector | undefined {
  if (!isJsonObject(value)) return;
  if (value.kind === "mounts" && isStringArray(value.mounts)) {
    return { kind: "mounts", mounts: value.mounts };
  }
  if (value.kind === "folders" && typeof value.mount === "string" && isStringArray(value.folders)) {
    return { kind: "folders", mount: value.mount, folders: value.folders };
  }
}

const isLevel = (value: unknown) => value === "viewer" || value === "editor" || value === "admin";
const isName = (value: unknown): value is string => typeof value === "string" && !!safeBaoName(value);

export function isAccessRole(value: unknown): value is AccessRole {
  return (
    isJsonObject(value) &&
    typeof value.name === "string" &&
    (value.description === undefined || typeof value.description === "string") &&
    isLevel(value.level) && !!envSelector(value.env) && isStringArray(value.paths)
  );
}

export function isRoleTemplate(value: unknown): value is RoleTemplate {
  return isJsonObject(value) && ["name", "description", "color", "policy"]
    .every((field) => typeof value[field] === "string");
}

/** Keep only definition fields, including inside the environment and role records. */
function projectCredential(value: unknown): ProjectCredential | null {
  if (!isJsonObject(value) || !isName(value.project) || !isLevel(value.level)) return null;
  if (typeof value.mount !== "string" || !value.mount || !safeAuthMount(value.mount)) return null;
  if (!isStringArray(value.paths) || !Array.isArray(value.roles)) return null;
  if (typeof value.createdAt !== "number" || !Number.isFinite(value.createdAt)) return null;
  if (value.ttl !== undefined && typeof value.ttl !== "string") return null;
  const env = envSelector(value.env);
  if (!env) return null;
  const roles: ProjectCredential["roles"] = [];
  for (const row of value.roles) {
    if (!isJsonObject(row) || typeof row.env !== "string" || !isName(row.role) || !isName(row.policy)) {
      return null;
    }
    roles.push({ env: row.env, role: row.role, policy: row.policy });
  }
  return {
    project: value.project, level: value.level, env, mount: value.mount,
    ttl: value.ttl, paths: value.paths, roles, createdAt: value.createdAt,
  };
}

export function projectCredentials(value: unknown): ProjectCredential[] | null {
  if (!Array.isArray(value)) return null;
  const credentials: ProjectCredential[] = [];
  for (const entry of value) {
    const definition = projectCredential(entry);
    if (!definition) return null;
    credentials.push(definition);
  }
  return credentials;
}
