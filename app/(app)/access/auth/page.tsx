"use client";

import { Key, LogIn, Pencil, Plus, Trash2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import * as React from "react";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { QueryError } from "@/components/query-error";
import { CopyButton } from "@/components/copy-button";
import { GoogleOidcWizard } from "@/components/google-oidc-wizard";
import { Button } from "@/components/ui/button";
import { Dialog, DialogHeader, DialogCancel } from "@/components/ui/dialog";
import { Disclosure } from "@/components/ui/disclosure";
import { Input } from "@/components/ui/input";
import { DetailPane, ListDetail, ListPane } from "@/components/list-detail";
import { allows, pathCapsQuery, usePathCaps } from "@/lib/acl";
import { buildBody, conflictingFields, roleFormValues, type FieldSpec } from "@/lib/auth-forms";
import { BaoError } from "@/lib/bao-client";
import { useNamespace } from "@/lib/namespace";
import { toast } from "@/lib/toast";
import { useTransport } from "@/lib/transport-context";
import { oidcCallbackUrl, useUiConfig } from "@/lib/ui-config";
import {
  AuthMount,
  authType,
  useApproleRoleId,
  useApproleRoles,
  useApproleRole,
  useAuthConfig,
  useAuthMethods,
  useAuthRole,
  useAuthRoles,
  useAuthTune,
  useCreateApproleRole,
  useCreateAuthRole,
  useCreateUserpassUser,
  useDeleteApproleRole,
  useDeleteAuthRole,
  useDeleteUserpassUser,
  useDisableAuth,
  useEnableAuth,
  useGenerateSecretId,
  useLdapConfig,
  useSetAuthConfig,
  useSetAuthTune,
  useSetLdapConfig,
  useUserpassUser,
  useUserpassUsers,
} from "@/lib/auth-methods";

const ENABLE_TYPES = ["userpass", "approle", "ldap", "jwt", "oidc", "cert", "kubernetes", "radius"];
function errMsg(e: unknown) {
  if (e instanceof BaoError) return e.errors.join(", ");
  if (e instanceof Error) return e.message; // e.g. a form field that failed validation
  return "Something went wrong";
}

export default function AuthMethodsPage() {
  const methods = useAuthMethods();
  const [selected, setSelected] = React.useState<AuthMount | null>(null);
  const [enabling, setEnabling] = React.useState(false);
  const [googleWizard, setGoogleWizard] = React.useState(false);
  const { raw } = useTransport();
  const [disabling, setDisabling] = React.useState<AuthMount | null>(null);
  const disable = useDisableAuth();

  const current =
    methods.data?.find((m) => m.path === selected?.path) ?? null;

  return (
    <ListDetail className="h-full" open={!!current} onBack={() => setSelected(null)} backLabel="All auth methods">
      <ListPane className="overflow-auto p-3 md:w-72">
        <Button size="sm" className="mb-2 w-full" onClick={() => setEnabling(true)}>
          <Plus /> Enable method
        </Button>
        {raw ? null : (
          <Button
            size="sm"
            variant="outline"
            className="mb-2 w-full"
            onClick={() => setGoogleWizard(true)}
          >
            <LogIn /> Set up Google sign-in
          </Button>
        )}
        {methods.isLoading ? (
          <p className="p-2 text-sm text-muted-foreground">Loading…</p>
        ) : methods.isError ? (
          <QueryError error={methods.error} what="auth methods" className="m-2" />
        ) : (
          <ul>
            {(methods.data ?? []).map((mth) => (
              <li
                key={mth.path}
                className={`group flex items-center gap-1 rounded-md pr-1 transition-colors duration-100 hover:bg-accent ${
                  current?.path === mth.path ? "bg-accent" : ""
                }`}
              >
                <button
                  onClick={() => setSelected(mth)}
                  aria-current={current?.path === mth.path ? "true" : undefined}
                  className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                >
                  <Key className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-mono">{mth.path}</span>
                    <span className="block text-xs text-muted-foreground">{mth.type}</span>
                  </span>
                </button>
                {mth.path !== "token/" ? (
                  // Always visible: a destructive control must not hide until hovered.
                  <button
                    type="button"
                    title="Disable"
                    aria-label={`Disable ${mth.path}`}
                    onClick={() => setDisabling(mth)}
                    className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground/50 transition-colors duration-150 hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 group-hover:text-muted-foreground"
                  >
                    <Trash2 className="size-4" />
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </ListPane>

      <DetailPane className="overflow-auto p-4 md:p-6">
        {!current ? (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
            Select an auth method, or enable a new one.
          </div>
        ) : (
          <MethodConfig key={current.path} method={current} />
        )}
      </DetailPane>

      {enabling ? (
        <EnableDialog
          onClose={() => setEnabling(false)}
          onEnabled={(p) => {
            setEnabling(false);
            const found = methods.data?.find((m) => m.path === p);
            if (found) setSelected(found);
          }}
        />
      ) : null}

      {googleWizard ? (
        <GoogleOidcWizard
          onClose={() => setGoogleWizard(false)}
          onDone={() => {
            setGoogleWizard(false);
            methods.refetch();
          }}
        />
      ) : null}

      <ConfirmDialog
        open={!!disabling}
        onClose={() => setDisabling(null)}
        onConfirm={async () => {
          await disable.mutateAsync(disabling!.path);
          if (selected?.path === disabling!.path) setSelected(null);
          setDisabling(null);
        }}
        title={`Disable ${disabling?.path}?`}
        description="Tokens issued via this method will stop working."
        confirmText={disabling?.path.replace(/\/$/, "")}
        confirmLabel="Disable method"
        pending={disable.isPending}
      />
    </ListDetail>
  );
}

function MethodConfig({ method }: { method: AuthMount }) {
  const type = authType(method.type);
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <div>
        <h2 className="font-mono text-lg font-semibold">{method.path}</h2>
        <p className="text-sm text-muted-foreground">
          type <span className="font-medium text-foreground">{method.type}</span>
          {method.description ? ` · ${method.description}` : ""}
        </p>
        {method.accessor ? (
          <p className="font-mono text-xs text-muted-foreground">{method.accessor}</p>
        ) : null}
      </div>

      {/* type-specific config leads (the common task) */}
      {type === "userpass" ? (
        <UserpassConfig mount={method.path} />
      ) : type === "approle" ? (
        <ApproleConfig mount={method.path} />
      ) : type === "ldap" ? (
        <LdapConfigPane mount={method.path} />
      ) : FIELD_SPECS[type] ? (
        <GenericConfig mount={method.path} spec={FIELD_SPECS[type]} />
      ) : (
        <p className="text-sm text-muted-foreground">
          A dedicated configuration UI for <span className="font-mono">{method.type}</span> is on the
          roadmap. The method is enabled and usable via the API/CLI; you can still tune it below.
        </p>
      )}

      {/* tune applies to every method — kept behind a disclosure */}
      <TuneSection path={method.path} />
    </div>
  );
}

function TuneSection({ path }: { path: string }) {
  const tune = useAuthTune(path);
  const save = useSetAuthTune(path);
  const [description, setDescription] = React.useState("");
  const [def, setDef] = React.useState("");
  const [max, setMax] = React.useState("");
  const [listed, setListed] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [saved, setSaved] = React.useState(false);

  React.useEffect(() => {
    if (tune.data) {
      setDescription(tune.data.description ?? "");
      setDef(String(tune.data.default_lease_ttl ?? ""));
      setMax(String(tune.data.max_lease_ttl ?? ""));
      setListed(tune.data.listing_visibility === "unauth");
    }
  }, [tune.data]);

  return (
    <Disclosure label="Tune (lease TTLs & description)">
      <form
        className="flex flex-col gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setError(null);
          setSaved(false);
          try {
            await save.mutateAsync({
              description,
              default_lease_ttl: def,
              max_lease_ttl: max,
              listing_visibility: listed ? "unauth" : "hidden",
            });
            setSaved(true);
          } catch (err) {
            setError(errMsg(err));
          }
        }}
      >
        <Field label="Description">
          <Input value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <div className="flex gap-3">
          <Field label="Default lease TTL">
            <Input value={def} onChange={(e) => setDef(e.target.value)} placeholder="e.g. 768h or seconds" />
          </Field>
          <Field label="Max lease TTL">
            <Input value={max} onChange={(e) => setMax(e.target.value)} placeholder="e.g. 768h or seconds" />
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={listed}
            onChange={(e) => setListed(e.target.checked)}
          />
          Show this method on the login page (listing_visibility)
        </label>
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <div className="flex items-center gap-3">
          <Button type="submit" size="sm" disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Save tune"}
          </Button>
          {saved ? <span className="text-xs text-emerald-600">Saved</span> : null}
        </div>
      </form>
    </Disclosure>
  );
}

function LdapConfigPane({ mount }: { mount: string }) {
  const cfg = useLdapConfig(mount);
  const save = useSetLdapConfig(mount);
  const [f, setF] = React.useState({ url: "", binddn: "", bindpass: "", userdn: "", groupdn: "" });
  const [error, setError] = React.useState<string | null>(null);
  const [saved, setSaved] = React.useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setF((s) => ({ ...s, [k]: e.target.value }));

  React.useEffect(() => {
    if (cfg.data) {
      setF((s) => ({
        ...s,
        url: cfg.data!.url ?? "",
        binddn: cfg.data!.binddn ?? "",
        userdn: cfg.data!.userdn ?? "",
        groupdn: cfg.data!.groupdn ?? "",
      }));
    }
  }, [cfg.data]);

  return (
    <div>
      <h3 className="mb-3 text-sm font-medium">Connection</h3>
      <form
        className="flex flex-col gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setError(null);
          setSaved(false);
          try {
            await save.mutateAsync({
              url: f.url,
              binddn: f.binddn,
              bindpass: f.bindpass || undefined,
              userdn: f.userdn,
              groupdn: f.groupdn,
            });
            setSaved(true);
          } catch (err) {
            setError(errMsg(err));
          }
        }}
      >
        <Field label="LDAP URL"><Input value={f.url} onChange={set("url")} className="font-mono" placeholder="ldaps://ldap.example.com" /></Field>
        <div className="flex gap-3">
          <Field label="Bind DN"><Input value={f.binddn} onChange={set("binddn")} className="font-mono" /></Field>
          <Field label="Bind password"><Input type="password" value={f.bindpass} onChange={set("bindpass")} /></Field>
        </div>
        <div className="flex gap-3">
          <Field label="User DN"><Input value={f.userdn} onChange={set("userdn")} className="font-mono" /></Field>
          <Field label="Group DN"><Input value={f.groupdn} onChange={set("groupdn")} className="font-mono" /></Field>
        </div>
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <div className="flex items-center gap-3">
          <Button type="submit" size="sm" disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Save connection"}
          </Button>
          {saved ? <span className="text-xs text-emerald-600">Saved</span> : null}
        </div>
      </form>
    </div>
  );
}

const mountPath = (mount: string) => mount.replace(/\/$/, "");

/** Auth backends store names lowercased, so "Payments" would overwrite "payments". */
const nameTaken = (names: string[] | undefined, name: string) =>
  !!names?.some((n) => n.toLowerCase() === name.toLowerCase());

const splitList = (v: string) => v.split(",").map((p) => p.trim()).filter(Boolean);

/** Editing reads the current values, then writes them back: offer it only
 *  once OpenBao confirms the token may do both (fail closed while loading). */
function useCanEdit(paths: string[]) {
  const caps = usePathCaps(paths);
  return (path: string) =>
    caps.isSuccess && allows(caps.data[path], ["read"]) && allows(caps.data[path], ["update"]);
}

type RoleLoader = { mutateAsync: (name: string) => Promise<Record<string, unknown>> };

/** Re-read right before an edit is saved, so carried-over values are current
 *  and the upsert can't recreate something deleted in the meantime, nor
 *  overwrite a field this edit changes that someone else changed too. */
async function reread(
  load: RoleLoader,
  name: string,
  edit: { fields: FieldSpec[]; body: Record<string, unknown>; before: Record<string, unknown> | null },
  onGone: () => void,
) {
  let current: Record<string, unknown>;
  try {
    current = await load.mutateAsync(name);
  } catch (err) {
    if (!(err instanceof BaoError && err.status === 404)) throw err;
    // End this edit: a retry must not hit a new user or role created under the same name.
    const msg = `"${name}" no longer exists`;
    toast.error(msg);
    onGone();
    throw new Error(msg);
  }
  const changed = conflictingFields(edit.fields, edit.body, edit.before, current);
  if (changed.length) {
    throw new Error(`${changed.join(", ")} changed since you opened "${name}". Close and edit again.`);
  }
  return current;
}

const toastError = (err: unknown) => toast.error(errMsg(err));

/** One submission at a time, held from the first await to the end. */
function useSubmitOnce() {
  const [saving, setSaving] = React.useState(false);
  const running = React.useRef(false);
  const run = (fn: () => Promise<unknown>) => async (e: React.FormEvent) => {
    e.preventDefault();
    if (running.current) return;
    running.current = true;
    setSaving(true);
    try {
      await fn();
    } finally {
      running.current = false;
      setSaving(false);
    }
  };
  return { saving, run };
}

const CHECK_FAILED = "Couldn't check whether this name is already taken. Try again.";

/** The spelling OpenBao evaluates a write's ACL on: most auth backends
 *  lowercase the name first; jwt/oidc roles keep it as typed (and store it
 *  lowercased). Add checks, reads and writes this one spelling. */
const lowerName = (name: string) => name.toLowerCase();
const typedName = (name: string) => name;

/** Add must not overwrite: an upsert to an existing name resets it. The list
 *  may be denied or filtered (list_scan_response_keys_filter_path), so a name
 *  it doesn't show is only free if the token can't update it (create-only:
 *  OpenBao refuses the overwrite) or a read of it says 404. */
function useAddGuard() {
  const qc = useQueryClient();
  const { namespace } = useNamespace();
  return async (
    refetch: () => Promise<{ data?: string[]; error: unknown }>,
    load: RoleLoader,
    name: string,
    pathFor: (name: string) => string,
    aclKey: (name: string) => string,
  ): Promise<string | null> => {
    // One path segment: "a/b" or ".." would write somewhere other than the check looked.
    if (name.includes("/") || name === "." || name === "..") return `"${name}" can't contain "/" or be "." or ".."`;
    const list = await refetch();
    if (!list.error && nameTaken(list.data, name)) return `"${name}" already exists`;
    if (list.error && !(list.error instanceof BaoError && list.error.status === 403)) return CHECK_FAILED;
    // capabilities-self matches the literal path, so check the spelling the
    // write's ACL is evaluated on (see `aclName`).
    const key = aclKey(name);
    const path = pathFor(key);
    let caps: string[] | undefined;
    try {
      caps = (await qc.fetchQuery({ ...pathCapsQuery(namespace, [path]), staleTime: 0 }))[path];
    } catch {
      return CHECK_FAILED;
    }
    if (allows(caps, ["create"]) && !allows(caps, ["update"])) return null;
    try {
      await load.mutateAsync(key);
      return `"${name}" already exists`;
    } catch (err) {
      return err instanceof BaoError && err.status === 404 ? null : CHECK_FAILED; // only the target's 404 means free
    }
  };
}

// --- userpass: users ---
const USERPASS_EDIT_FIELDS: FieldSpec[] = [
  { key: "token_policies", label: "Token policies", kind: "list", placeholder: "default" },
];

function UserpassConfig({ mount }: { mount: string }) {
  const users = useUserpassUsers(mount);
  const create = useCreateUserpassUser(mount);
  const del = useDeleteUserpassUser(mount);
  const load = useUserpassUser(mount);
  const [removing, setRemoving] = React.useState<string | null>(null);
  const [editing, setEditing] = React.useState<string | null>(null);
  const [open, setOpen] = React.useState(false);
  const [username, setUsername] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [policies, setPolicies] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [initialPolicies, setInitialPolicies] = React.useState("");
  const [loaded, setLoaded] = React.useState<Record<string, unknown> | null>(null);
  const userPath = (u: string) => `auth/${mountPath(mount)}/users/${u}`;
  const canEdit = useCanEdit((users.data ?? []).map(userPath));
  // One dialog operation at a time, so a late read or save can't hijack another dialog.
  const submit = useSubmitOnce();
  const addGuard = useAddGuard();
  const busy = load.isPending || create.isPending || submit.saving;

  function openDialog(user: string | null, data: Record<string, unknown> | null) {
    const userPolicies = roleFormValues(USERPASS_EDIT_FIELDS, data).token_policies ?? "";
    setLoaded(data);
    setEditing(user);
    setUsername(user ?? "");
    setPassword("");
    setPolicies(userPolicies);
    setInitialPolicies(userPolicies);
    setError(null);
    setOpen(true);
  }

  function close() {
    setOpen(false);
    // Don't keep a typed password around: not in state, not in the mutation's variables.
    setPassword("");
    create.reset();
  }

  function editUser(u: string) {
    return load
      .mutateAsync(u)
      .then((data) => openDialog(u, data))
      .catch(toastError);
  }

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-medium">Users</h3>
        <Button size="sm" variant="outline" onClick={() => openDialog(null, null)} disabled={busy || users.isLoading}>
          <Plus /> Add user
        </Button>
      </div>
      <ul className="divide-y rounded-md border">
        {(users.data ?? []).map((u) => (
          <li key={u} className="flex items-center justify-between px-3 py-2 text-sm">
            <span className="font-mono">{u}</span>
            <div className="flex items-center gap-1">
              {canEdit(userPath(u)) ? (
                <Button variant="ghost" size="icon" title="Edit" disabled={busy} onClick={() => { del.reset(); editUser(u); }}>
                  <Pencil />
                </Button>
              ) : null}
              <Button variant="ghost" size="icon" title="Delete" disabled={busy} onClick={() => { del.reset(); setRemoving(u); }}>
                <Trash2 />
              </Button>
            </div>
          </li>
        ))}
        {users.isError ? <li className="p-3"><QueryError error={users.error} what="userpass users" /></li> : users.data?.length === 0 ? (
          <li className="px-3 py-6 text-center text-sm text-muted-foreground">No users yet.</li>
        ) : null}
      </ul>

      <ConfirmDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={`Delete user ${removing}?`}
        description={"They can no longer sign in with this userpass mount. Existing tokens keep working until they expire."}
        confirmLabel="Delete"
        pending={del.isPending}
        error={del.error ? errMsg(del.error) : null}
        onConfirm={async () => {
          if (!removing) return;
          await del.mutateAsync(removing);
          setRemoving(null);
        }}
      />

      {open ? (
        <Dialog open onClose={close} dismissible={!busy}>
          <DialogHeader
            title={editing ? `Edit user ${editing}` : "Add user"}
            onClose={close}
          />
          <form
            className="flex flex-col gap-4"
            onSubmit={submit.run(async () => {
              setError(null);
              const name = username.trim();
              if (!name) return setError("Username is required");
              if (!editing && !password) return setError("Password is required");
              // Writing a user is an upsert: a new name is created, an edited
              // one is updated (an empty password keeps the current one).
              // check a fresh list: someone may have added the name since it loaded
              const blocked = editing ? null : await addGuard(users.refetch, load, name, userPath, lowerName);
              if (blocked) return setError(blocked);
              // an edit sends only what changed, so it can't undo someone else's change
              const newPolicies = editing && policies === initialPolicies ? undefined : splitList(policies);
              try {
                if (editing) {
                  const body = newPolicies ? { token_policies: newPolicies } : {};
                  await reread(load, editing, { fields: USERPASS_EDIT_FIELDS, body, before: loaded }, () => {
                    close();
                    void users.refetch();
                  });
                }
                await create.mutateAsync({
                  username: editing ?? lowerName(name), // the path the Add guard checked
                  password: editing ? password || undefined : password,
                  policies: newPolicies,
                });
                close();
              } catch (err) {
                setError(errMsg(err));
              }
            })}
          >
            <Field label="Username">
              <Input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                disabled={!!editing}
                className="font-mono"
                autoFocus={!editing}
              />
            </Field>
            <Field label="Password">
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={editing ? "Leave blank to keep the current password" : undefined}
                autoComplete="new-password"
                autoFocus={!!editing}
              />
            </Field>
            <Field label="Token policies (comma-separated)">
              <Input value={policies} onChange={(e) => setPolicies(e.target.value)} className="font-mono" placeholder="default" />
            </Field>
            {error ? <p className="text-sm text-destructive">{error}</p> : null}
            <div className="flex justify-end gap-2">
              <DialogCancel onClose={close} disabled={busy} />
              <Button type="submit" disabled={busy}>{editing ? "Save" : "Add"}</Button>
            </div>
          </form>
        </Dialog>
      ) : null}
    </div>
  );
}

// --- approle: roles + role-id / secret-id ---
const APPROLE_EDIT_FIELDS: FieldSpec[] = [
  { key: "token_policies", label: "Token policies", kind: "list", placeholder: "default" },
];

function ApproleConfig({ mount }: { mount: string }) {
  const roles = useApproleRoles(mount);
  const create = useCreateApproleRole(mount);
  const del = useDeleteApproleRole(mount);
  const load = useApproleRole(mount);
  const [removing, setRemoving] = React.useState<string | null>(null);
  const [editing, setEditing] = React.useState<string | null>(null);
  const roleId = useApproleRoleId();
  const secretId = useGenerateSecretId();
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const [policies, setPolicies] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [creds, setCreds] = React.useState<{ role: string; roleId?: string; secretId?: string } | null>(null);
  const [initialPolicies, setInitialPolicies] = React.useState("");
  const [loaded, setLoaded] = React.useState<Record<string, unknown> | null>(null);
  const rolePath = (r: string) => `auth/${mountPath(mount)}/role/${r}`;
  const canEdit = useCanEdit((roles.data ?? []).map(rolePath));
  const submit = useSubmitOnce();
  const addGuard = useAddGuard();
  const busy = load.isPending || create.isPending || submit.saving;

  function openDialog(role: string | null, data: Record<string, unknown> | null) {
    const rolePolicies = roleFormValues(APPROLE_EDIT_FIELDS, data).token_policies ?? "";
    setLoaded(data);
    setEditing(role);
    setName(role ?? "");
    setPolicies(rolePolicies);
    setInitialPolicies(rolePolicies);
    setError(null);
    setOpen(true);
  }

  function editRole(r: string) {
    return load
      .mutateAsync(r)
      .then((data) => openDialog(r, data))
      .catch(toastError);
  }

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-medium">Roles</h3>
        <Button size="sm" variant="outline" onClick={() => openDialog(null, null)} disabled={busy || roles.isLoading}>
          <Plus /> Add role
        </Button>
      </div>
      <ul className="divide-y rounded-md border">
        {(roles.data ?? []).map((r) => (
          <li key={r} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 text-sm">
            <span className="min-w-0 break-all font-mono">{r}</span>
            <div className="flex flex-wrap gap-1">
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  const id = await roleId.mutateAsync({ mount, role: r });
                  setCreds({ role: r, roleId: id });
                }}
              >
                Get role-id
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  const sid = await secretId.mutateAsync({ mount, role: r });
                  setCreds((c) => ({ role: r, roleId: c?.role === r ? c.roleId : undefined, secretId: sid }));
                }}
              >
                Generate secret-id
              </Button>
              {canEdit(rolePath(r)) ? (
                <Button variant="ghost" size="icon" title="Edit" disabled={busy} onClick={() => { del.reset(); editRole(r); }}>
                  <Pencil />
                </Button>
              ) : null}
              <Button variant="ghost" size="icon" title="Delete" disabled={busy} onClick={() => { del.reset(); setRemoving(r); }}>
                <Trash2 />
              </Button>
            </div>
          </li>
        ))}
        {roles.isError ? <li className="p-3"><QueryError error={roles.error} what="AppRole roles" /></li> : roles.data?.length === 0 ? (
          <li className="px-3 py-6 text-center text-sm text-muted-foreground">No roles yet.</li>
        ) : null}
      </ul>

      <ConfirmDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={`Delete AppRole ${removing}?`}
        description={"Every role-id and secret-id issued for it stops working immediately. Services using it can no longer log in."}
        confirmText={removing ?? undefined}
        confirmLabel="Delete"
        pending={del.isPending}
        error={del.error ? errMsg(del.error) : null}
        onConfirm={async () => {
          if (!removing) return;
          await del.mutateAsync(removing);
          setRemoving(null);
        }}
      />

      {creds ? (
        <div className="mt-4 rounded-md border bg-muted/40 p-3">
          <div className="mb-2 text-sm font-medium">Credentials for {creds.role}</div>
          {creds.roleId ? (
            <CredRow label="role_id" value={creds.roleId} />
          ) : null}
          {creds.secretId ? (
            <CredRow label="secret_id" value={creds.secretId} />
          ) : null}
          <p className="mt-2 text-xs text-muted-foreground">
            Use these with the AppRole login method. The secret_id is shown once.
          </p>
        </div>
      ) : null}

      {open ? (
        <Dialog open onClose={() => setOpen(false)} dismissible={!busy}>
          <DialogHeader
            title={editing ? `Edit role ${editing}` : "Add role"}
            onClose={() => setOpen(false)}
          />
          <form
            className="flex flex-col gap-4"
            onSubmit={submit.run(async () => {
              setError(null);
              if (!name.trim()) return setError("Name is required");
              // Writing a role is an upsert: adding an existing name would overwrite it.
              const blocked = editing ? null : await addGuard(roles.refetch, load, name.trim(), rolePath, lowerName);
              if (blocked) return setError(blocked);
              const newPolicies = editing && policies === initialPolicies ? undefined : splitList(policies);
              try {
                if (editing) {
                  const body = newPolicies ? { token_policies: newPolicies } : {};
                  await reread(load, editing, { fields: APPROLE_EDIT_FIELDS, body, before: loaded }, () => {
                    setOpen(false);
                    void roles.refetch();
                  });
                }
                // Settings not shown here are kept by the update.
                await create.mutateAsync({ name: editing ?? lowerName(name.trim()), policies: newPolicies });
                setOpen(false);
              } catch (err) {
                setError(errMsg(err));
              }
            })}
          >
            <Field label="Role name">
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={!!editing}
                className="font-mono"
                autoFocus={!editing}
              />
            </Field>
            <Field label="Token policies (comma-separated)">
              <Input value={policies} onChange={(e) => setPolicies(e.target.value)} className="font-mono" placeholder="default" autoFocus={!!editing} />
            </Field>
            {error ? <p className="text-sm text-destructive">{error}</p> : null}
            <div className="flex justify-end gap-2">
              <DialogCancel onClose={() => setOpen(false)} disabled={busy} />
              <Button type="submit" disabled={busy}>{editing ? "Save" : "Add"}</Button>
            </div>
          </form>
        </Dialog>
      ) : null}
    </div>
  );
}

function CredRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center gap-2 py-1">
      <span className="w-20 text-xs text-muted-foreground">{label}</span>
      <code className="min-w-0 flex-1 truncate text-sm">{value}</code>
      <CopyButton value={value} />
    </div>
  );
}

function EnableDialog({
  onClose,
  onEnabled,
}: {
  onClose: () => void;
  onEnabled: (path: string) => void;
}) {
  const enable = useEnableAuth();
  const [type, setType] = React.useState("userpass");
  const [path, setPath] = React.useState("userpass");
  const [error, setError] = React.useState<string | null>(null);

  return (
    <Dialog open onClose={onClose}>
      <DialogHeader title="Enable auth method" onClose={onClose} />
      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setError(null);
          try {
            await enable.mutateAsync({ path: path.trim(), type });
            onEnabled(`${path.trim()}/`);
          } catch (err) {
            setError(errMsg(err));
          }
        }}
      >
        <Field label="Type">
          <select
            value={type}
            onChange={(e) => {
              setType(e.target.value);
              setPath(e.target.value);
            }}
            className="h-9 rounded-md border bg-transparent px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {ENABLE_TYPES.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </Field>
        <Field label="Mount path">
          <Input value={path} onChange={(e) => setPath(e.target.value)} className="font-mono" />
        </Field>
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <div className="flex justify-end gap-2">
          <DialogCancel onClose={onClose} />
          <Button type="submit" disabled={enable.isPending}>Enable</Button>
        </div>
      </form>
    </Dialog>
  );
}

// --- generic config + roles, driven by per-type field specs ---

const REDIRECT_URI_TOKEN = "{redirect_uri}";

type MethodSpec = {
  config: FieldSpec[];
  roles?: {
    base: string;
    label: string;
    addLabel: string;
    fields: FieldSpec[];
    /** Settings the backend resets to defaults when an update omits them, so
     *  an edit resends their current values from the read. */
    keep?: string[];
    /** The write's ACL is evaluated on the name as typed, not lowercased. */
    caseSensitiveAcl?: boolean;
  };
};

const ROLE = {
  base: "role",
  label: "Roles",
  addLabel: "Add role",
};

const FIELD_SPECS: Record<string, MethodSpec> = {
  jwt: {
    config: [
      { key: "oidc_discovery_url", label: "OIDC discovery URL", placeholder: "https://issuer.example.com" },
      { key: "jwks_url", label: "JWKS URL" },
      { key: "bound_issuer", label: "Bound issuer" },
      { key: "oidc_client_id", label: "OIDC client ID" },
      { key: "oidc_client_secret", label: "OIDC client secret", kind: "password" },
      { key: "default_role", label: "Default role" },
    ],
    roles: {
      ...ROLE,
      fields: [
        { key: "token_policies", label: "Token policies", kind: "list", placeholder: "default" },
        { key: "user_claim", label: "User claim", placeholder: "sub" },
        { key: "groups_claim", label: "Groups claim", placeholder: "groups" },
        { key: "oidc_scopes", label: "OIDC scopes", kind: "list", placeholder: "openid, email, profile" },
        { key: "bound_audiences", label: "Bound audiences", kind: "list" },
        { key: "bound_claims_type", label: "Bound claims type", placeholder: "string or glob" },
        {
          key: "bound_claims",
          label: "Bound claims (JSON object)",
          kind: "json",
          placeholder: '{"email":["*@acme.com"]}',
        },
        { key: "allowed_redirect_uris", label: "Allowed redirect URIs", kind: "list" },
        { key: "role_type", label: "Role type", placeholder: "oidc or jwt" },
      ],
      keep: ["role_type", "bound_claims_type", "callback_mode", "oidc_disable_confirmation"],
      caseSensitiveAcl: true,
    },
  },
  kubernetes: {
    config: [
      { key: "kubernetes_host", label: "Kubernetes host", placeholder: "https://kubernetes.default.svc" },
      { key: "kubernetes_ca_cert", label: "CA certificate (PEM)", kind: "textarea" },
      { key: "token_reviewer_jwt", label: "Token reviewer JWT", kind: "textarea" },
    ],
    roles: {
      ...ROLE,
      fields: [
        { key: "bound_service_account_names", label: "Service account names", kind: "list", placeholder: "vault-auth" },
        { key: "bound_service_account_namespaces", label: "Namespaces", kind: "list", placeholder: "default" },
        // Namespaces matching this selector are allowed too, so it must not be hidden.
        {
          key: "bound_service_account_namespace_selector",
          label: "Namespace selector (also allowed)",
          kind: "textarea", // YAML selectors are multi-line
          placeholder: '{"matchLabels":{"team":"payments"}}',
        },
        { key: "token_policies", label: "Token policies", kind: "list", placeholder: "default" },
      ],
      keep: ["bound_service_account_namespace_selector"],
    },
  },
  cert: {
    config: [],
    roles: {
      base: "certs",
      label: "Trusted certificates",
      addLabel: "Add certificate",
      fields: [
        { key: "certificate", label: "Certificate (PEM)", kind: "textarea" },
        { key: "token_policies", label: "Token policies", kind: "list", placeholder: "default" },
        { key: "allowed_common_names", label: "Allowed common names", kind: "list" },
      ],
    },
  },
};
// OIDC reuses JWT's fields, but a working sign-in role needs role_type "oidc"
// and this app's callback in allowed_redirect_uris — prefill both so a role
// created here doesn't yield an empty auth_url at login.
FIELD_SPECS.oidc = {
  ...FIELD_SPECS.jwt,
  roles: {
    ...FIELD_SPECS.jwt.roles!,
    fields: FIELD_SPECS.jwt.roles!.fields.map((f) =>
      f.key === "allowed_redirect_uris"
        ? { ...f, default: REDIRECT_URI_TOKEN }
        : f.key === "role_type"
          ? { ...f, default: "oidc" }
          : f,
    ),
  },
};

function DynField({
  field,
  value,
  onChange,
}: {
  field: FieldSpec;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <Field label={field.label}>
      {field.kind === "textarea" || field.kind === "json" ? (
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.placeholder}
          spellCheck={false}
          className="h-24 w-full rounded-md border bg-transparent p-2 font-mono text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      ) : (
        <Input
          type={field.kind === "password" ? "password" : "text"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.placeholder}
          className={field.kind === "list" ? "font-mono" : undefined}
        />
      )}
    </Field>
  );
}

function GenericConfig({ mount, spec }: { mount: string; spec: MethodSpec }) {
  return (
    <div className="flex flex-col gap-5">
      {spec.config.length ? <ConfigFields mount={mount} fields={spec.config} /> : null}
      {spec.roles ? <RolesPanel mount={mount} spec={spec.roles} /> : null}
    </div>
  );
}

function ConfigFields({ mount, fields }: { mount: string; fields: FieldSpec[] }) {
  const cfg = useAuthConfig(mount);
  const save = useSetAuthConfig(mount);
  const [vals, setVals] = React.useState<Record<string, string>>({});
  const [error, setError] = React.useState<string | null>(null);
  const [saved, setSaved] = React.useState(false);

  React.useEffect(() => {
    if (!cfg.data) return;
    const init: Record<string, string> = {};
    for (const f of fields) {
      const v = cfg.data[f.key];
      if (v != null && f.kind !== "password") {
        init[f.key] = Array.isArray(v) ? v.join(", ") : String(v);
      }
    }
    setVals(init);
  }, [cfg.data, fields]);

  return (
    <div>
      <h3 className="mb-3 text-sm font-medium">Configuration</h3>
      <form
        className="flex flex-col gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setError(null);
          setSaved(false);
          try {
            await save.mutateAsync(buildBody(fields, vals));
            setSaved(true);
          } catch (err) {
            setError(errMsg(err));
          }
        }}
      >
        {fields.map((f) => (
          <DynField
            key={f.key}
            field={f}
            value={vals[f.key] ?? ""}
            onChange={(v) => setVals((s) => ({ ...s, [f.key]: v }))}
          />
        ))}
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <div className="flex items-center gap-3">
          <Button type="submit" size="sm" disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Save configuration"}
          </Button>
          {saved ? <span className="text-xs text-emerald-600">Saved</span> : null}
        </div>
      </form>
    </div>
  );
}

function RolesPanel({
  mount,
  spec,
}: {
  mount: string;
  spec: NonNullable<MethodSpec["roles"]>;
}) {
  const roles = useAuthRoles(mount, spec.base);
  const create = useCreateAuthRole(mount, spec.base);
  const del = useDeleteAuthRole(mount, spec.base);
  const load = useAuthRole(mount, spec.base);
  const [removing, setRemoving] = React.useState<string | null>(null);
  const [editing, setEditing] = React.useState<string | null>(null);
  const uiConfig = useUiConfig();
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const [vals, setVals] = React.useState<Record<string, string>>({});
  const [initial, setInitial] = React.useState<Record<string, string>>({});
  const [loaded, setLoaded] = React.useState<Record<string, unknown> | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const rolePath = (r: string) => `auth/${mountPath(mount)}/${spec.base}/${r}`;
  const aclName = spec.caseSensitiveAcl ? typedName : lowerName;
  const canEdit = useCanEdit((roles.data ?? []).map(rolePath));
  const submit = useSubmitOnce();
  const addGuard = useAddGuard();
  const busy = load.isPending || create.isPending || submit.saving;

  function addRole() {
    // Prefer the OPENBAO_UI_PUBLIC_URL override so a manually-created
    // OIDC role registers the same redirect URI the login route sends.
    const redirectUri = oidcCallbackUrl(uiConfig.data?.publicUrl);
    const init: Record<string, string> = {};
    for (const f of spec.fields) {
      if (f.default != null) {
        init[f.key] = f.default.replace(REDIRECT_URI_TOKEN, redirectUri);
      }
    }
    setEditing(null);
    setName("");
    setVals(init);
    setError(null);
    setOpen(true);
  }

  function editRole(r: string) {
    return load
      .mutateAsync(r)
      .then((data) => {
        const values = roleFormValues(spec.fields, data);
        setEditing(r);
        setName(r);
        setVals(values);
        setInitial(values);
        setLoaded(data);
        setError(null);
        setOpen(true);
      })
      .catch(toastError);
  }

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-medium">{spec.label}</h3>
        <Button size="sm" variant="outline" onClick={addRole} disabled={busy || roles.isLoading}>
          <Plus /> {spec.addLabel}
        </Button>
      </div>
      <ul className="divide-y rounded-md border">
        {(roles.data ?? []).map((r) => (
          <li key={r} className="flex items-center justify-between px-3 py-2 text-sm">
            <span className="font-mono">{r}</span>
            <div className="flex items-center gap-1">
              {canEdit(rolePath(r)) ? (
                <Button variant="ghost" size="icon" title="Edit" disabled={busy} onClick={() => { del.reset(); editRole(r); }}>
                  <Pencil />
                </Button>
              ) : null}
              <Button variant="ghost" size="icon" title="Delete" disabled={busy} onClick={() => { del.reset(); setRemoving(r); }}>
                <Trash2 />
              </Button>
            </div>
          </li>
        ))}
        {roles.isError ? <li className="p-3"><QueryError error={roles.error} what={`${spec.label.toLowerCase()} roles`} /></li> : roles.data?.length === 0 ? (
          <li className="px-3 py-6 text-center text-sm text-muted-foreground">None yet.</li>
        ) : null}
      </ul>

      <ConfirmDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={`Delete role ${removing}?`}
        description={"Logins that map to this role stop working."}
        confirmLabel="Delete"
        pending={del.isPending}
        error={del.error ? errMsg(del.error) : null}
        onConfirm={async () => {
          if (!removing) return;
          await del.mutateAsync(removing);
          setRemoving(null);
        }}
      />

      {open ? (
        <Dialog
          open
          onClose={() => setOpen(false)}
          className="max-h-[min(90dvh,calc(100dvh-2rem))] max-w-lg overflow-y-auto"
          dismissible={!busy}
        >
          <DialogHeader
            title={editing ? `Edit ${editing}` : spec.addLabel}
            onClose={() => setOpen(false)}
          />
          <form
            className="flex flex-col gap-3"
            onSubmit={submit.run(async () => {
              setError(null);
              if (!name.trim()) return setError("Name is required");
              // Writing a role is an upsert: adding an existing name would overwrite it.
              const blocked = editing ? null : await addGuard(roles.refetch, load, name.trim(), rolePath, aclName);
              if (blocked) return setError(blocked);
              try {
                // Fields not shown here are kept by the update.
                let body = buildBody(spec.fields, vals, editing ? initial : undefined);
                if (editing) {
                  const current = await reread(load, editing, { fields: spec.fields, body, before: loaded }, () => {
                    setOpen(false);
                    void roles.refetch();
                  });
                  const kept = (spec.keep ?? []).filter((k) => current?.[k] != null).map((k) => [k, current[k]]);
                  body = { ...Object.fromEntries(kept), ...body };
                }
                await create.mutateAsync({ name: editing ?? aclName(name.trim()), body });
                setOpen(false);
              } catch (err) {
                setError(errMsg(err));
              }
            })}
          >
            <Field label="Name">
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={!!editing}
                className="font-mono"
                autoFocus={!editing}
              />
            </Field>
            {spec.fields.map((f) => (
              <DynField
                key={f.key}
                field={f}
                value={vals[f.key] ?? ""}
                onChange={(v) => setVals((s) => ({ ...s, [f.key]: v }))}
              />
            ))}
            {error ? <p className="text-sm text-destructive">{error}</p> : null}
            <div className="flex justify-end gap-2">
              <DialogCancel onClose={() => setOpen(false)} disabled={busy} />
              <Button type="submit" disabled={busy}>Save</Button>
            </div>
          </form>
        </Dialog>
      ) : null}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-2">
      <span className="text-sm font-medium leading-none">{label}</span>
      {children}
    </label>
  );
}
