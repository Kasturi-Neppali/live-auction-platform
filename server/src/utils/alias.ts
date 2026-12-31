/** Public bidder alias, e.g. "Priya Nair" -> "P***a N." so identities stay private in bid history. */
export function bidderAlias(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0] ?? 'Bidder';
  const masked = first.length <= 2 ? `${first[0]}*` : `${first[0]}***${first[first.length - 1]}`;
  const lastInitial = parts.length > 1 ? ` ${parts[parts.length - 1][0].toUpperCase()}.` : '';
  return `${masked}${lastInitial}`;
}
