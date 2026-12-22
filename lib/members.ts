/**
 * Team-member names. Entities created by a sign-in (LDAP, OIDC, …) get a
 * generated OpenBao name; the person's identity lives in the entity's login
 * aliases. The Team list shows and searches the alias names, falling back to
 * the generated name for hand-made entities.
 */

export type MemberAlias = {
  name: string;
  mount_path?: string;
};

export type MemberLike = {
  name: string;
  aliases?: MemberAlias[] | null;
};

/** Distinct alias names in mount order; empty names are dropped. */
export function memberAliasNames(aliases: MemberAlias[] | null | undefined): string[] {
  const names: string[] = [];
  for (const alias of aliases ?? []) {
    if (alias?.name && !names.includes(alias.name)) names.push(alias.name);
  }
  return names;
}

/** The list label: the login alias people know; falls back to the entity name. */
export function memberDisplayName(member: MemberLike): string {
  return member.aliases?.find((a) => a?.name)?.name ?? member.name;
}

/** Case-insensitive substring match on the generated name and every alias. */
export function memberMatches(member: MemberLike, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [member.name, ...memberAliasNames(member.aliases)].some(
    (n) => n.toLowerCase().includes(q),
  );
}
