/**
 * Group-tree key helpers for GridLite's grouped view (#51).
 *
 * A group's key lists its values from the top level down, one segment per
 * level: `dept=s:Eng::team=s:A`. Values are encoded, so a value containing
 * `::` or `=` can't fake a level boundary, and NULL (`n`) can't collide with
 * the string "null" (`s:null`).
 */

const SEP = "::";

function encodeValue(value: unknown): string {
  if (value === null || value === undefined) return "n";
  return `s:${encodeURIComponent(String(value))}`;
}

/** Key for a group, from its values in level order (object insertion order). */
export function groupKeyOf(values: Record<string, unknown>): string {
  return Object.entries(values)
    .map(([col, val]) => `${encodeURIComponent(col)}=${encodeValue(val)}`)
    .join(SEP);
}

/** Number of levels in a key (1 = top-level group). */
export function keyDepth(key: string): number {
  return key === "" ? 0 : key.split(SEP).length;
}

/** The ancestor of `key` with `levels` levels (or `key` itself if it's no deeper). */
export function keyPrefix(key: string, levels: number): string {
  return key.split(SEP).slice(0, levels).join(SEP);
}

/** True when `key` is `ancestor` or nested anywhere below it. */
export function isWithin(key: string, ancestor: string): boolean {
  return key === ancestor || key.startsWith(ancestor + SEP);
}

/**
 * Keys that no longer exist after a summary refresh.
 *
 * `parentKey` is the group whose summary emitted (null for the top-level
 * summary). `survivingChildKeys` are the keys of its direct children in the
 * new result. A key below the parent is stale when the child it descends from
 * is gone. Keys outside the parent, the parent itself, and anything nested
 * under a surviving child are kept, so expanded sub-groups survive live
 * updates.
 */
export function staleKeys(
  keys: Iterable<string>,
  parentKey: string | null,
  survivingChildKeys: Set<string>,
): string[] {
  const childLevels = parentKey === null ? 1 : keyDepth(parentKey) + 1;
  const stale: string[] = [];
  for (const key of keys) {
    if (parentKey !== null && (key === parentKey || !isWithin(key, parentKey)))
      continue;
    if (keyDepth(key) < childLevels) continue;
    if (!survivingChildKeys.has(keyPrefix(key, childLevels))) stale.push(key);
  }
  return stale;
}
