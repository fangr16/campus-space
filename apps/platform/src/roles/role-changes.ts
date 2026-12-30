import {
  GRANTABLE_PERMISSIONS,
  PERMISSION_LABELS,
  type Permission,
  type RoleDto,
} from "@campus/contracts";
import type { RoleDraft } from "./roles.repository";

/*
 * The change log's one-line summaries (TASK-088), in the words the roles page uses: permission
 * names without their notes, roles by name. `names` maps role codes to names; a code missing
 * from it is shown as it is.
 */

const permissionWord = (code: string) =>
  (PERMISSION_LABELS[code as Permission] ?? code).replace(/（.*）$/, "");

const labelled = (label: string, words: string | null) => (words ? `${label}：${words}` : null);

/** "+甲 −乙", or null when nothing changed. */
function diffWords(
  before: readonly string[],
  after: readonly string[],
  word: (code: string) => string,
): string | null {
  const added = after.filter((c) => !before.includes(c)).map((c) => `+${word(c)}`);
  const removed = before.filter((c) => !after.includes(c)).map((c) => `−${word(c)}`);
  const all = [...added, ...removed];
  return all.length > 0 ? all.join(" ") : null;
}

export function describeCreate(draft: RoleDraft, names: ReadonlyMap<string, string>): string {
  const role = (c: string) => names.get(c) ?? c;
  const parts = [`新建角色「${draft.name}」`];
  parts.push(`权限：${draft.permissions.map(permissionWord).join("、") || "无"}`);
  if (draft.inherits.length > 0) parts.push(`继承：${draft.inherits.map(role).join("、")}`);
  if (draft.conflictsWith.length > 0)
    parts.push(`互斥：${draft.conflictsWith.map(role).join("、")}`);
  return parts.join("；");
}

export function describeUpdate(
  before: RoleDto,
  draft: RoleDraft,
  names: ReadonlyMap<string, string>,
): string {
  const role = (c: string) => names.get(c) ?? c;
  const grantable = (list: readonly string[]) =>
    list.filter((p) => (GRANTABLE_PERMISSIONS as readonly string[]).includes(p));
  const parts = [
    before.name !== draft.name ? `名称：${before.name} → ${draft.name}` : null,
    before.description !== draft.description ? "说明已改" : null,
    labelled("权限", diffWords(grantable(before.permissions), draft.permissions, permissionWord)),
    labelled("继承", diffWords(before.inherits, draft.inherits, role)),
    labelled("互斥", diffWords(before.conflictsWith, draft.conflictsWith, role)),
  ].filter((p): p is string => p !== null);
  return parts.length > 0 ? parts.join("；") : "没有变化";
}

export function describeAssignment(
  before: readonly string[],
  after: readonly string[],
  names: ReadonlyMap<string, string>,
): string {
  const words = diffWords(before, after, (c) => names.get(c) ?? c);
  return words ? `角色：${words}` : "角色没有变化";
}

/** "删除角色「馆员」，从 2 人身上去掉；组长不再继承它；与审批人的互斥解除". */
export function describeDelete(
  role: RoleDto,
  heirs: readonly string[],
  names: ReadonlyMap<string, string>,
): string {
  const named = (codes: readonly string[]) => codes.map((c) => names.get(c) ?? c).join("、");
  return [
    `删除角色「${role.name}」${role.userCount > 0 ? `，从 ${role.userCount} 人身上去掉` : ""}`,
    heirs.length > 0 ? `${named(heirs)}不再继承它的权限` : null,
    role.conflictsWith.length > 0 ? `与${named(role.conflictsWith)}的互斥解除` : null,
  ]
    .filter((part): part is string => part !== null)
    .join("；");
}
