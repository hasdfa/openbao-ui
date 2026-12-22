import { describe, expect, it } from "vitest";

import {
  memberAliasNames,
  memberDisplayName,
  memberMatches,
} from "@/lib/members";

// Entities created by a sign-in carry generated names; the person's identity
// is the alias (e.g. the LDAP uid or the OIDC email).
const ldapMember = {
  id: "e1",
  name: "entity_5ea8e325",
  aliases: [{ name: "jdoe", mount_path: "ldap/" }],
};
const oidcMember = {
  id: "e2",
  name: "entity_9f2c11ab",
  aliases: [{ name: "Jane.Doe@acme.com", mount_path: "oidc/" }],
};
const manualMember = { id: "e3", name: "deploy-bot", aliases: [] };
const noAliasField = { id: "e4", name: "backup-operator" };

describe("memberAliasNames", () => {
  it("returns alias names in mount order", () => {
    expect(
      memberAliasNames([
        { name: "jdoe", mount_path: "ldap/" },
        { name: "jdoe@acme.com", mount_path: "oidc/" },
      ]),
    ).toEqual(["jdoe", "jdoe@acme.com"]);
  });

  it("drops empty names and dedupes", () => {
    expect(
      memberAliasNames([
        { name: "" },
        { name: "jdoe" },
        { name: "jdoe", mount_path: "ldap-2/" },
      ]),
    ).toEqual(["jdoe"]);
  });

  it("tolerates missing aliases", () => {
    expect(memberAliasNames(null)).toEqual([]);
    expect(memberAliasNames(undefined)).toEqual([]);
  });
});

describe("memberDisplayName", () => {
  it("prefers the first login alias", () => {
    expect(memberDisplayName(ldapMember)).toBe("jdoe");
    expect(memberDisplayName(oidcMember)).toBe("Jane.Doe@acme.com");
  });

  it("falls back to the generated entity name", () => {
    expect(memberDisplayName(manualMember)).toBe("deploy-bot");
    expect(memberDisplayName(noAliasField)).toBe("backup-operator");
  });

  it("skips alias entries without a name", () => {
    expect(memberDisplayName({ name: "entity_x", aliases: [{ name: "" }] })).toBe("entity_x");
  });
});

describe("memberMatches", () => {
  it("matches everything on an empty query", () => {
    expect(memberMatches(ldapMember, "")).toBe(true);
    expect(memberMatches(ldapMember, "   ")).toBe(true);
  });

  it("matches the generated name", () => {
    expect(memberMatches(ldapMember, "5ea8e325")).toBe(true);
    expect(memberMatches(ldapMember, "ENTITY_5EA8E325")).toBe(true);
    expect(memberMatches(manualMember, "bot")).toBe(true);
  });

  it("matches an alias name case-insensitively", () => {
    expect(memberMatches(ldapMember, "jdoe")).toBe(true);
    expect(memberMatches(ldapMember, "JDOE")).toBe(true);
    expect(memberMatches(oidcMember, "jane.doe@acme.com")).toBe(true);
    expect(memberMatches(oidcMember, "DOE@ACME")).toBe(true);
  });

  it("matches any of several aliases", () => {
    const member = {
      id: "e5",
      name: "entity_00000000",
      aliases: [{ name: "jdoe", mount_path: "ldap/" }, { name: "jane@acme.com", mount_path: "oidc/" }],
    };
    expect(memberMatches(member, "jane@")).toBe(true);
    expect(memberMatches(member, "jdo")).toBe(true);
    expect(memberMatches(member, "smist")).toBe(false);
  });

  it("rejects non-matching queries", () => {
    expect(memberMatches(ldapMember, "asmith")).toBe(false);
    expect(memberMatches(oidcMember, "entity_5ea8e325")).toBe(false);
  });
});
