/**
 * Typed records in the UI store's config table. Each pairs a name with a Zod
 * schema from lib/schemas, so its type, its validation and its storage key are
 * declared once. Server-only.
 *
 * Unreadable data throws instead of reading as empty: lists are saved whole, so
 * an empty stand-in would be written back over the real records.
 */
import { z } from "zod";

import { getConfig, setConfig, updateConfig } from "@/lib/db";
import { accessRole } from "@/lib/schemas/access-role";
import { onboarding } from "@/lib/schemas/onboarding";
import { projectCredential } from "@/lib/schemas/project-credential";
import { roleTemplate } from "@/lib/schemas/role-template";
import { uiSettings } from "@/lib/schemas/ui-settings";

/** An OpenBao namespace ("" = root), or null for a record shared by the whole server. */
type Namespace = string | null;

const storageKey = (name: string, ns: Namespace) => (ns === null ? name : `${name}::${ns}`);

/** "roles.0.level: Invalid option", for API errors and logs. */
export function describeIssue(error: z.ZodError): string {
  const [{ path, message }] = error.issues;
  return path.length ? `${path.join(".")}: ${message}` : message;
}

function parseRecord<T extends z.ZodType>(schema: T, key: string, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (!result.success) throw new Error(`"${key}" is not valid: ${describeIssue(result.error)}`);
  return result.data;
}

async function readStored<T extends z.ZodType>(schema: T, key: string): Promise<z.output<T> | null> {
  const value = await getConfig(key);
  return value === null ? null : parseRecord(schema, key, value);
}

/** A list of `item`, saved as a whole. */
function configList<T extends z.ZodType>(name: string, item: T) {
  const schema = z.array(item);
  return {
    schema,
    get(ns: Namespace): Promise<z.output<T>[] | null> {
      return readStored(schema, storageKey(name, ns));
    },
    async set(ns: Namespace, items: z.output<T>[]): Promise<void> {
      const key = storageKey(name, ns);
      await setConfig(key, parseRecord(schema, key, items));
    },
  };
}

/** A single object, changed in place. */
function configObject<T extends z.ZodObject>(name: string, schema: T) {
  return {
    get(ns: Namespace): Promise<z.output<T> | null> {
      return readStored(schema, storageKey(name, ns));
    },
    /**
     * Atomic read-change-write. `change` gets the raw object and its result is
     * stored as is once it validates, so settings written by a newer version
     * survive a rollback.
     */
    update(ns: Namespace, change: (current: Record<string, unknown>) => Record<string, unknown>) {
      const key = storageKey(name, ns);
      return updateConfig<Record<string, unknown>>(key, (current) => {
        const next = change(current ?? {});
        parseRecord(schema, key, next);
        return next;
      });
    },
  };
}

export const accessRoles = configList("access-roles", accessRole);
export const roleTemplates = configList("role-templates", roleTemplate);
export const projectCredentials = configList("project-credentials", projectCredential);
export const onboardingProgress = configObject("onboarding", onboarding);
export const uiSettingsStore = configObject("ui", uiSettings);
