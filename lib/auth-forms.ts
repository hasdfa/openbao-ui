/**
 * Form logic for auth-method roles: turning form input into OpenBao write
 * bodies, and read responses back into form values for the edit dialog.
 * Pure — the auth page renders the fields around these.
 */

export type FieldSpec = {
  key: string;
  label: string;
  kind?: "text" | "password" | "textarea" | "list" | "json";
  placeholder?: string;
  /** Prefilled when adding a new role. `{redirect_uri}` expands to this app's
   *  OIDC callback so OIDC roles work out of the box. */
  default?: string;
};

function emptyValue(f: FieldSpec): unknown {
  if (f.kind === "list") return [];
  if (f.kind === "json") return {};
  return "";
}

/** Turn form values into an OpenBao write body. Empty fields are skipped so a
 *  create leaves backend defaults instead of writing empty values. When
 *  editing, pass the prefilled `prev` values: only changed fields are sent
 *  (OpenBao keeps any field an update omits), and a cleared one is sent empty. */
export function buildBody(
  fields: FieldSpec[],
  vals: Record<string, string>,
  prev?: Record<string, string>,
) {
  const body: Record<string, unknown> = {};
  for (const f of fields) {
    const raw = vals[f.key];
    if (prev && (raw ?? "") === (prev[f.key] ?? "")) continue;
    if (raw == null || raw === "") {
      if (prev?.[f.key]) body[f.key] = emptyValue(f);
      continue;
    }
    if (f.kind === "list") {
      body[f.key] = raw.split(",").map((s) => s.trim()).filter(Boolean);
      continue;
    }
    if (f.kind === "json") {
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        throw new Error(`${f.label} must be valid JSON`);
      }
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error(`${f.label} must be a JSON object`);
      }
      body[f.key] = parsed;
      continue;
    }
    body[f.key] = raw;
  }
  return body;
}

/** Labels of the fields an edit changes (keys in `body`) that someone else also
 *  changed since the dialog opened (`before` vs `current` read responses):
 *  saving would silently overwrite them. Compares raw values, not form text. */
export function conflictingFields(
  fields: FieldSpec[],
  body: Record<string, unknown>,
  before: Record<string, unknown> | null | undefined,
  current: Record<string, unknown> | null | undefined,
): string[] {
  const raw = (d: typeof before, k: string) => JSON.stringify(d?.[k] ?? null);
  return fields.filter((f) => f.key in body && raw(before, f.key) !== raw(current, f.key)).map((f) => f.label);
}

/**
 * Serialize a role read response into the string values the form fields use:
 * lists become comma-separated, JSON fields pretty-printed, the rest stringed.
 * Password fields are write-only and never prefilled. Empty result keys mean
 * "leave the field blank".
 */
export function roleFormValues(
  fields: FieldSpec[],
  data: Record<string, unknown> | null | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of fields) {
    if (f.kind === "password") continue;
    const v = data?.[f.key];
    if (v == null) continue;
    if (f.kind === "list") {
      out[f.key] = Array.isArray(v) ? v.join(", ") : String(v);
    } else if (f.kind === "json") {
      out[f.key] = typeof v === "string" ? v : JSON.stringify(v, null, 2);
    } else {
      out[f.key] = String(v);
    }
  }
  return out;
}
