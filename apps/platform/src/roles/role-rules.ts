/*
 * The RBAC rules over roles (REQ-X-07, TASK-088), pure so they can be tested on their own:
 * inheritance (RBAC1) must not go round in a circle, and no person may hold two roles in
 * conflict (static separation of duty, RBAC2), counting the roles their roles inherit.
 */

/** role code -> codes of the roles it inherits directly. */
export type Inherits = ReadonlyMap<string, readonly string[]>;

/** The roles given and every role they inherit, however far down. */
export function closureOf(roles: Iterable<string>, inherits: Inherits): Set<string> {
  const seen = new Set<string>();
  const queue = [...roles];
  while (queue.length > 0) {
    const role = queue.pop() as string;
    if (seen.has(role)) continue;
    seen.add(role);
    queue.push(...(inherits.get(role) ?? []));
  }
  return seen;
}

/**
 * The first of `juniors` that already leads back to `role`, or null. What `role` inherits now
 * does not matter: a circle must reach `role` before it could follow `role`'s own links.
 */
export function cycleThrough(
  role: string,
  juniors: readonly string[],
  inherits: Inherits,
): string | null {
  return juniors.find((junior) => closureOf([junior], inherits).has(role)) ?? null;
}

/** A conflict between two roles, the pair in alphabetical order. */
export type Conflict = readonly [string, string];

export function pairOf(a: string, b: string): Conflict {
  return a < b ? [a, b] : [b, a];
}

/** The conflicting pairs found among the roles a person holds, counting inheritance. */
export function conflictsHeld(
  held: Iterable<string>,
  inherits: Inherits,
  conflicts: readonly Conflict[],
): Conflict[] {
  const all = closureOf(held, inherits);
  return conflicts.filter(([a, b]) => all.has(a) && all.has(b));
}

/** The roles that hold `target`: itself and every role that inherits it, however far up. */
export function rolesReaching(
  target: string,
  roles: Iterable<string>,
  inherits: Inherits,
): string[] {
  return [...roles].filter((role) => closureOf([role], inherits).has(target));
}
