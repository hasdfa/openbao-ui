import type { KvFieldWrite, KvFolderValue } from "@/lib/kv";

// Staged edits for the fields table: nothing here touches OpenBao.
// `planWrites` turns what was typed into one write per changed secret, or says
// why it cannot.

/** A new value for one field of one secret in one environment. */
export type Draft = {
  mount: string;
  path: string;
  key: string;
  value: string;
  /** Version of the secret the edit was typed against. */
  base: number;
};

/** A field being added to a secret; `values` holds the environments filled in. */
export type NewKey = {
  id: string;
  path: string;
  name: string;
  values: Record<string, string>;
};

export type PlanError = { path: string; mount?: string; message: string };

/** A new field's value for one environment; clearing it takes the environment out. */
export function withNewKeyValue(row: NewKey, mount: string, value: string): NewKey {
  const values = { ...row.values };
  if (value === "") delete values[mount];
  else values[mount] = value;
  return { ...row, values };
}

export const secretId = (mount: string, path: string) => `${mount}\u0000${path}`;
export const draftId = (mount: string, path: string, key: string) =>
  `${mount}\u0000${path}\u0000${key}`;

const where = (path: string) => path.split("/").pop() ?? path;

export function planWrites(input: {
  drafts: Draft[];
  newKeys: NewKey[];
  /** values[mount][path], as loaded now. */
  values: Record<string, Record<string, KvFolderValue>>;
  isV2: (mount: string) => boolean;
  /** Raw mode: one engine, so a missing value is not "in any environment". */
  raw?: boolean;
}): { writes: KvFieldWrite[]; errors: PlanError[] } {
  const errors: PlanError[] = [];
  type Change = { mount: string; path: string; set: Map<string, unknown>; stale: boolean };
  const changes = new Map<string, Change>();
  const change = (mount: string, path: string) => {
    const id = secretId(mount, path);
    let c = changes.get(id);
    if (!c) changes.set(id, (c = { mount, path, set: new Map(), stale: false }));
    return c;
  };

  for (const d of input.drafts) {
    const c = change(d.mount, d.path);
    const current = input.values[d.mount]?.[d.path];
    if (current?.status !== "ok") continue; // reported once per secret below
    if (current.version !== d.base) c.stale = true;
    const was = Object.hasOwn(current.data, d.key) ? current.data[d.key] : "";
    if (typeof was === "string") {
      c.set.set(d.key, d.value);
      continue;
    }
    // The stored value is a number, boolean, list or object: keep it one.
    try {
      c.set.set(d.key, JSON.parse(d.value));
    } catch {
      errors.push({
        path: d.path,
        mount: d.mount,
        message: `${d.key} in ${where(d.path)} is not text. Enter JSON, for example true, 42 or {"a": 1}.`,
      });
    }
  }

  for (const n of input.newKeys) {
    const name = n.name.trim();
    const mounts = Object.keys(n.values);
    if (!name) {
      errors.push({ path: n.path, message: "A new field needs a name." });
      continue;
    }
    if (mounts.length === 0) {
      const message = input.raw
        ? `${name} has no value yet.`
        : `${name} has no value in any environment yet.`;
      errors.push({ path: n.path, message });
      continue;
    }
    for (const mount of mounts) {
      const c = change(mount, n.path);
      const existing = input.values[mount]?.[n.path];
      const taken =
        c.set.has(name) ||
        (existing?.status === "ok" && Object.hasOwn(existing.data, name));
      if (taken) errors.push({ path: n.path, mount, message: `${name} already exists here.` });
      else c.set.set(name, n.values[mount]);
    }
  }

  const writes: KvFieldWrite[] = [];
  for (const c of changes.values()) {
    const current = input.values[c.mount]?.[c.path];
    if (current?.status !== "ok" || !current.canEdit) {
      errors.push({
        path: c.path,
        mount: c.mount,
        message:
          current?.status === "ok"
            ? `${where(c.path)} cannot be edited with this token.`
            : `${where(c.path)} is not readable right now, so its edits cannot be saved. Undo them or reload.`,
      });
      continue;
    }
    const v2 = input.isV2(c.mount);
    if (c.stale) {
      errors.push({
        path: c.path,
        mount: c.mount,
        message: `${where(c.path)} changed in OpenBao since you started editing (now v${current.version}). Undo its edits and make them again.`,
      });
      continue;
    }
    if (c.set.size === 0) continue;
    writes.push({
      mount: c.mount,
      v2,
      path: c.path,
      data: { ...current.data, ...Object.fromEntries(c.set) },
      cas: v2 ? current.version : undefined,
    });
  }
  return { writes, errors };
}

export type Edits = { drafts: Record<string, Draft>; newKeys: NewKey[] };

/**
 * Staged edits after a save: drop what was written, keep what failed, and leave
 * alone anything that was not part of this save (typed while it ran, or sitting
 * in a column that is not on screen).
 */
export function settleEdits(
  now: Edits,
  sent: { drafts: Draft[]; newKeys: NewKey[] },
  failed: { mount: string; path: string }[],
): Edits {
  const lost = new Set(failed.map((f) => secretId(f.mount, f.path)));
  const written = (mount: string, path: string) => !lost.has(secretId(mount, path));
  const sentDrafts = new Map(sent.drafts.map((d) => [draftId(d.mount, d.path, d.key), d.value]));
  const sentNew = new Map(sent.newKeys.map((n) => [n.id, n]));
  return {
    drafts: Object.fromEntries(
      Object.entries(now.drafts).filter(
        ([id, d]) => !(sentDrafts.get(id) === d.value && written(d.mount, d.path)),
      ),
    ),
    newKeys: now.newKeys.flatMap((n) => {
      const was = sentNew.get(n.id);
      // Renamed while the save ran: what was written is not this row any more.
      if (!was || was.name.trim() !== n.name.trim()) return [n];
      const values = Object.fromEntries(
        Object.entries(n.values).filter(
          ([m, v]) => !(was.values[m] === v && written(m, n.path)),
        ),
      );
      return Object.keys(values).length ? [{ ...n, values }] : [];
    }),
  };
}

/** Staged edits without those typed into one environment's column. */
export function dropMount(edits: Edits, mount: string): Edits {
  return {
    drafts: Object.fromEntries(
      Object.entries(edits.drafts).filter(([, d]) => d.mount !== mount),
    ),
    newKeys: edits.newKeys.map((n) => ({
      ...n,
      values: Object.fromEntries(Object.entries(n.values).filter(([m]) => m !== mount)),
    })),
  };
}
