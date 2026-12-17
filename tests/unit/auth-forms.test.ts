import { describe, expect, it } from "vitest";

import { buildBody, conflictingFields, roleFormValues } from "@/lib/auth-forms";

const fields = [
  { key: "token_policies", label: "Token policies", kind: "list" as const },
  { key: "user_claim", label: "User claim" },
  { key: "bound_claims", label: "Bound claims", kind: "json" as const },
  { key: "client_secret", label: "Client secret", kind: "password" as const },
  { key: "certificate", label: "Certificate", kind: "textarea" as const },
];

describe("buildBody", () => {
  it("splits lists, keeps strings, and parses JSON objects", () => {
    expect(
      buildBody(fields, {
        token_policies: "default, payments-reader",
        user_claim: "email",
        bound_claims: '{"email":["*@acme.com"]}',
      }),
    ).toEqual({
      token_policies: ["default", "payments-reader"],
      user_claim: "email",
      bound_claims: { email: ["*@acme.com"] },
    });
  });

  it("skips empty fields so a create keeps backend defaults", () => {
    expect(buildBody(fields, { token_policies: "", user_claim: "sub" })).toEqual({
      user_claim: "sub",
    });
    expect(buildBody(fields, {})).toEqual({});
  });

  it("sends cleared fields empty when editing, so the update does not keep them", () => {
    const prev = { token_policies: "a, b", user_claim: "sub", bound_claims: '{"a":1}', certificate: "PEM" };
    expect(buildBody(fields, { user_claim: "sub" }, prev)).toEqual({
      token_policies: [],
      bound_claims: {},
      certificate: "",
    });
    // fields that were blank before stay out of the body
    expect(buildBody(fields, {}, { user_claim: "" })).toEqual({});
  });

  it("sends only changed fields when editing", () => {
    // an untouched list item with a comma must not be re-split into two
    const prev = { token_policies: "a", bound_audiences: "urn:team:ops,finance", user_claim: "sub" };
    const listFields = [...fields, { key: "bound_audiences", label: "Bound audiences", kind: "list" as const }];
    expect(buildBody(listFields, { ...prev, token_policies: "a, b" }, prev)).toEqual({
      token_policies: ["a", "b"],
    });
    expect(buildBody(listFields, prev, prev)).toEqual({});
  });

  it("rejects invalid and non-object JSON", () => {
    expect(() => buildBody([fields[2]], { bound_claims: "{nope" })).toThrow(
      "Bound claims must be valid JSON",
    );
    expect(() => buildBody([fields[2]], { bound_claims: "[1,2]" })).toThrow(
      "Bound claims must be a JSON object",
    );
  });
});

describe("conflictingFields", () => {
  const before = { token_policies: ["reader", "admin"], user_claim: "sub" };
  it("flags an edited field that changed on the server since the dialog opened", () => {
    const body = { token_policies: ["reader", "admin", "audit"] };
    expect(conflictingFields(fields, body, before, { token_policies: ["reader"], user_claim: "sub" })).toEqual([
      "Token policies",
    ]);
  });
  it("compares raw values, not their comma-joined form text", () => {
    const body = { token_policies: ["a", "b", "c"] };
    expect(conflictingFields(fields, body, { token_policies: ["a", "b"] }, { token_policies: ["a, b"] })).toEqual([
      "Token policies",
    ]);
  });
  it("ignores server changes to fields the edit doesn't touch, and unchanged ones", () => {
    const body = { user_claim: "email" };
    expect(conflictingFields(fields, body, before, { token_policies: ["reader"], user_claim: "sub" })).toEqual([]);
  });
});

describe("roleFormValues", () => {
  it("serializes a read response into form values", () => {
    expect(
      roleFormValues(fields, {
        token_policies: ["default", "policy-a"],
        user_claim: "email",
        bound_claims: { email: ["*@acme.com"] },
        certificate: "-----BEGIN CERTIFICATE-----",
        token_ttl: 7200,
      }),
    ).toEqual({
      token_policies: "default, policy-a",
      user_claim: "email",
      bound_claims: '{\n  "email": [\n    "*@acme.com"\n  ]\n}',
      certificate: "-----BEGIN CERTIFICATE-----",
    });
  });

  it("never prefills password fields", () => {
    const vals = roleFormValues(fields, { client_secret: "hush", user_claim: "sub" });
    expect(vals.client_secret).toBeUndefined();
    expect(vals.user_claim).toBe("sub");
  });

  it("leaves unknown and null fields blank", () => {
    expect(roleFormValues(fields, { token_ttl: 3600, user_claim: null })).toEqual({});
    expect(roleFormValues(fields, null)).toEqual({});
    expect(roleFormValues(fields, undefined)).toEqual({});
  });

  it("keeps JSON provided as a string as-is", () => {
    expect(roleFormValues(fields, { bound_claims: '{"a":1}' }).bound_claims).toBe('{"a":1}');
  });
});
