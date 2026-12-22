"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { baoFetch, BaoError } from "@/lib/bao-client";
import { useNamespace } from "@/lib/namespace";

export type AuthMount = {
  path: string; // e.g. "userpass/"
  type: string;
  description?: string;
  accessor?: string;
};

// In a child namespace OpenBao reports the built-in token method as ns_token.
export const authType = (type: string) => (type === "ns_token" ? "token" : type);

// ---------------------------------------------------------------------------
// Auth method mounts (sys/auth)
// ---------------------------------------------------------------------------

export function useAuthMethods() {
  const { namespace } = useNamespace();
  return useQuery({
    queryKey: ["auth-methods", namespace],
    queryFn: async (): Promise<AuthMount[]> => {
      const res = await baoFetch<{
        data: Record<string, { type: string; description?: string; accessor?: string }>;
      }>({ path: "sys/auth", namespace });
      return Object.entries(res.data)
        .filter(([, v]) => v && typeof v === "object" && "type" in v)
        .map(([path, v]) => ({ path, type: v.type, description: v.description, accessor: v.accessor }));
    },
  });
}

export function useEnableAuth() {
  const qc = useQueryClient();
  const { namespace } = useNamespace();
  return useMutation({
    meta: { success: "Auth method enabled", silentError: true },
    mutationFn: async (vars: { path: string; type: string; description?: string }) =>
      baoFetch({
        path: `sys/auth/${vars.path.replace(/\/$/, "")}`,
        method: "POST",
        namespace,
        body: { type: vars.type, description: vars.description },
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["auth-methods", namespace] }),
  });
}

export function useDisableAuth() {
  const qc = useQueryClient();
  const { namespace } = useNamespace();
  return useMutation({
    meta: { success: "Auth method disabled" },
    mutationFn: async (path: string) =>
      baoFetch({
        path: `sys/auth/${path.replace(/\/$/, "")}`,
        method: "DELETE",
        namespace,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["auth-methods", namespace] }),
  });
}

// ---------------------------------------------------------------------------
// userpass: users
// ---------------------------------------------------------------------------

const m = (s: string) => s.replace(/\/$/, "");

export function useUserpassUsers(mount: string) {
  const { namespace } = useNamespace();
  return useQuery({
    queryKey: ["userpass-users", namespace, m(mount)],
    queryFn: async () => {
      try {
        const res = await baoFetch<{ data: { keys: string[] } }>({
          path: `auth/${m(mount)}/users`,
          namespace,
          list: true,
        });
        return res.data?.keys ?? [];
      } catch (err) {
        if (err instanceof BaoError && err.status === 404) return [] as string[];
        throw err;
      }
    },
  });
}

export function useCreateUserpassUser(mount: string) {
  const qc = useQueryClient();
  const { namespace } = useNamespace();
  return useMutation({
    meta: { success: "User saved", silentError: true },
    gcTime: 0, // the variables hold a password: drop them as soon as the dialog lets go
    mutationFn: async (vars: { username: string; password?: string; policies?: string[] }) =>
      baoFetch({
        path: `auth/${m(mount)}/users/${vars.username}`,
        method: "POST",
        namespace,
        // userpass updates merge: an omitted password or policy list is kept.
        body: { password: vars.password || undefined, token_policies: vars.policies },
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["userpass-users", namespace, m(mount)] }),
  });
}

/** Read one user for the edit dialog (userpass writes merge, so the edit is
 *  an upsert of the same path). */
export function useUserpassUser(mount: string) {
  const { namespace } = useNamespace();
  return useMutation({
    meta: { silentError: true }, // callers report: a toast on open, the dialog on save
    mutationFn: async (username: string) => {
      const res = await baoFetch<{ data: Record<string, unknown> }>({
        path: `auth/${m(mount)}/users/${username}`,
        namespace,
      });
      return res.data;
    },
  });
}

export function useDeleteUserpassUser(mount: string) {
  const qc = useQueryClient();
  const { namespace } = useNamespace();
  return useMutation({
    meta: { success: "User deleted" },
    mutationFn: async (username: string) =>
      baoFetch({ path: `auth/${m(mount)}/users/${username}`, method: "DELETE", namespace }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["userpass-users", namespace, m(mount)] }),
  });
}

// ---------------------------------------------------------------------------
// approle: roles + role-id / secret-id
// ---------------------------------------------------------------------------

export function useApproleRoles(mount: string) {
  const { namespace } = useNamespace();
  return useQuery({
    queryKey: ["approle-roles", namespace, m(mount)],
    queryFn: async () => {
      try {
        const res = await baoFetch<{ data: { keys: string[] } }>({
          path: `auth/${m(mount)}/role`,
          namespace,
          list: true,
        });
        return res.data?.keys ?? [];
      } catch (err) {
        if (err instanceof BaoError && err.status === 404) return [] as string[];
        throw err;
      }
    },
  });
}

export function useCreateApproleRole(mount: string) {
  const qc = useQueryClient();
  const { namespace } = useNamespace();
  return useMutation({
    meta: { success: "Role saved", silentError: true },
    mutationFn: async (vars: { name: string; policies?: string[]; ttl?: string }) =>
      baoFetch({
        path: `auth/${m(mount)}/role/${vars.name}`,
        method: "POST",
        namespace,
        // approle updates merge: an omitted policy list is kept.
        body: { token_policies: vars.policies, token_ttl: vars.ttl || undefined },
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["approle-roles", namespace, m(mount)] }),
  });
}

/** Read one role for the edit dialog (approle writes merge, so the edit is an
 *  upsert of the same path). */
export function useApproleRole(mount: string) {
  const { namespace } = useNamespace();
  return useMutation({
    meta: { silentError: true }, // callers report: a toast on open, the dialog on save
    mutationFn: async (name: string) => {
      const res = await baoFetch<{ data: Record<string, unknown> }>({
        path: `auth/${m(mount)}/role/${name}`,
        namespace,
      });
      return res.data;
    },
  });
}

export function useDeleteApproleRole(mount: string) {
  const qc = useQueryClient();
  const { namespace } = useNamespace();
  return useMutation({
    meta: { success: "Role deleted" },
    mutationFn: async (name: string) =>
      baoFetch({ path: `auth/${m(mount)}/role/${name}`, method: "DELETE", namespace }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["approle-roles", namespace, m(mount)] }),
  });
}

export function useApproleRoleId() {
  const { namespace } = useNamespace();
  return useMutation({
    mutationFn: async (vars: { mount: string; role: string }) => {
      const res = await baoFetch<{ data: { role_id: string } }>({
        path: `auth/${m(vars.mount)}/role/${vars.role}/role-id`,
        namespace,
      });
      return res.data.role_id;
    },
  });
}

export function useGenerateSecretId() {
  const { namespace } = useNamespace();
  return useMutation({
    mutationFn: async (vars: { mount: string; role: string }) => {
      const res = await baoFetch<{ data: { secret_id: string } }>({
        path: `auth/${m(vars.mount)}/role/${vars.role}/secret-id`,
        method: "POST",
        namespace,
        body: {},
      });
      return res.data.secret_id;
    },
  });
}

// ---------------------------------------------------------------------------
// Tune (applies to every auth mount): description + lease TTLs
// ---------------------------------------------------------------------------

export type AuthTune = {
  description?: string;
  default_lease_ttl: number;
  max_lease_ttl: number;
  token_type?: string;
  // "unauth" surfaces the method on the (unauthenticated) login page;
  // "hidden" (default) keeps it off the discovery list.
  listing_visibility?: string;
};

export function useAuthTune(path: string) {
  const { namespace } = useNamespace();
  return useQuery({
    queryKey: ["auth-tune", namespace, m(path)],
    queryFn: async () => {
      const res = await baoFetch<{ data: AuthTune }>({
        path: `sys/auth/${m(path)}/tune`,
        namespace,
      });
      return res.data;
    },
  });
}

export function useSetAuthTune(path: string) {
  const qc = useQueryClient();
  const { namespace } = useNamespace();
  return useMutation({
    meta: { success: "Tune saved", silentError: true },
    mutationFn: async (vars: {
      description?: string;
      default_lease_ttl?: string;
      max_lease_ttl?: string;
      listing_visibility?: string;
    }) =>
      baoFetch({
        path: `sys/auth/${m(path)}/tune`,
        method: "POST",
        namespace,
        body: vars,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["auth-tune", namespace, m(path)] });
      qc.invalidateQueries({ queryKey: ["auth-methods", namespace] });
    },
  });
}

// ---------------------------------------------------------------------------
// Generic config + roles (jwt/oidc/kubernetes/cert ...)
// ---------------------------------------------------------------------------

export function useAuthConfig(mount: string) {
  const { namespace } = useNamespace();
  return useQuery({
    queryKey: ["auth-config", namespace, m(mount)],
    queryFn: async (): Promise<Record<string, unknown> | null> => {
      try {
        const res = await baoFetch<{ data: Record<string, unknown> }>({
          path: `auth/${m(mount)}/config`,
          namespace,
        });
        return res.data;
      } catch (err) {
        if (err instanceof BaoError && err.status === 404) return null; // not configured yet
        throw err;
      }
    },
  });
}

export function useSetAuthConfig(mount: string) {
  const qc = useQueryClient();
  const { namespace } = useNamespace();
  return useMutation({
    meta: { success: "Configuration saved", silentError: true },
    mutationFn: async (cfg: Record<string, unknown>) =>
      baoFetch({ path: `auth/${m(mount)}/config`, method: "POST", namespace, body: cfg }),
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: ["auth-config", namespace, m(mount)] }),
  });
}

export function useAuthRoles(mount: string, base: string) {
  const { namespace } = useNamespace();
  return useQuery({
    queryKey: ["auth-roles", namespace, m(mount), base],
    queryFn: async () => {
      try {
        const res = await baoFetch<{ data: { keys: string[] } }>({
          path: `auth/${m(mount)}/${base}`,
          namespace,
          list: true,
        });
        return res.data?.keys ?? [];
      } catch (err) {
        if (err instanceof BaoError && err.status === 404) return [] as string[];
        throw err;
      }
    },
  });
}

export function useCreateAuthRole(mount: string, base: string) {
  const qc = useQueryClient();
  const { namespace } = useNamespace();
  return useMutation({
    meta: { success: "Saved", silentError: true },
    mutationFn: async (vars: { name: string; body: Record<string, unknown> }) =>
      baoFetch({
        path: `auth/${m(mount)}/${base}/${vars.name}`,
        method: "POST",
        namespace,
        body: vars.body,
      }),
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: ["auth-roles", namespace, m(mount), base] }),
  });
}

export function useDeleteAuthRole(mount: string, base: string) {
  const qc = useQueryClient();
  const { namespace } = useNamespace();
  return useMutation({
    meta: { success: "Deleted" },
    mutationFn: async (name: string) =>
      baoFetch({ path: `auth/${m(mount)}/${base}/${name}`, method: "DELETE", namespace }),
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: ["auth-roles", namespace, m(mount), base] }),
  });
}

/** Read one role for the edit dialog (auth role writes merge — the edit is an
 *  upsert of the same path). */
export function useAuthRole(mount: string, base: string) {
  const { namespace } = useNamespace();
  return useMutation({
    meta: { silentError: true }, // callers report: a toast on open, the dialog on save
    mutationFn: async (name: string) => {
      const res = await baoFetch<{ data: Record<string, unknown> }>({
        path: `auth/${m(mount)}/${base}/${name}`,
        namespace,
      });
      return res.data;
    },
  });
}

// ---------------------------------------------------------------------------
// LDAP connection config (a common method)
// ---------------------------------------------------------------------------

export type LdapConfig = {
  url?: string;
  binddn?: string;
  userdn?: string;
  groupdn?: string;
  userattr?: string;
  groupattr?: string;
  insecure_tls?: boolean;
};

export function useLdapConfig(mount: string) {
  const { namespace } = useNamespace();
  return useQuery({
    queryKey: ["ldap-config", namespace, m(mount)],
    queryFn: async (): Promise<LdapConfig | null> => {
      try {
        const res = await baoFetch<{ data: LdapConfig }>({
          path: `auth/${m(mount)}/config`,
          namespace,
        });
        return res.data;
      } catch (err) {
        if (err instanceof BaoError && err.status === 404) return null; // not configured yet
        throw err;
      }
    },
  });
}

export function useSetLdapConfig(mount: string) {
  const qc = useQueryClient();
  const { namespace } = useNamespace();
  return useMutation({
    meta: { success: "Connection saved", silentError: true },
    mutationFn: async (cfg: LdapConfig & { bindpass?: string }) =>
      baoFetch({
        path: `auth/${m(mount)}/config`,
        method: "POST",
        namespace,
        body: cfg,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["ldap-config", namespace, m(mount)] }),
  });
}
