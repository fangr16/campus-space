import type { RoleDto } from "@campus/contracts";
import { describe, expect, it } from "vitest";
import { describeAssignment, describeCreate, describeDelete, describeUpdate } from "./role-changes";

const names = new Map([
  ["student", "学生"],
  ["approver", "审批人"],
]);

const draft = {
  name: "馆员",
  description: null,
  permissions: ["m1.violation.void"],
  inherits: ["student"],
  conflictsWith: ["approver"],
};

const before: RoleDto = {
  code: "librarian",
  name: "馆员",
  description: null,
  builtIn: false,
  permissions: ["m1.room.manage", "platform.role.manage"],
  inherits: [],
  conflictsWith: ["approver"],
  userCount: 1,
};

describe("change log summaries (TASK-088)", () => {
  it("says what a new role holds, inherits and is in conflict with, by name", () => {
    expect(describeCreate(draft, names)).toBe(
      "新建角色「馆员」；权限：作废违约；继承：学生；互斥：审批人",
    );
    expect(
      describeCreate({ ...draft, permissions: [], inherits: [], conflictsWith: [] }, names),
    ).toBe("新建角色「馆员」；权限：无");
    expect(
      describeCreate({ ...draft, inherits: ["student", "approver"], conflictsWith: [] }, names),
    ).toBe("新建角色「馆员」；权限：作废违约；继承：学生、审批人");
  });

  it("lists only what an update changed, never the permissions nobody may grant", () => {
    expect(describeUpdate(before, draft, names)).toBe("权限：+作废违约 −管理自习室；继承：+学生");
    expect(
      describeUpdate(
        before,
        {
          ...draft,
          name: "图书馆员",
          description: "新说明",
          permissions: ["m1.room.manage"],
          inherits: [],
        },
        names,
      ),
    ).toBe("名称：馆员 → 图书馆员；说明已改");
    const kept = { ...draft, permissions: ["m1.room.manage"], inherits: [] };
    expect(describeUpdate(before, { ...kept, conflictsWith: [] }, names)).toBe("互斥：−审批人");
    expect(describeUpdate(before, kept, names)).toBe("没有变化");
  });

  it("writes a change of someone's roles as added and removed, a gone role by its code", () => {
    expect(describeAssignment(["student"], ["approver", "ghost"], names)).toBe(
      "角色：+审批人 +ghost −学生",
    );
    expect(describeAssignment(["student"], ["student"], names)).toBe("角色没有变化");
  });
});

describe("deleting a role in the log", () => {
  it("says who lost the role, which roles stop inheriting it and which conflicts end", () => {
    const deleted = { ...before, userCount: 2, conflictsWith: ["approver"] };
    expect(describeDelete(deleted, ["student"], names)).toBe(
      "删除角色「馆员」，从 2 人身上去掉；学生不再继承它的权限；与审批人的互斥解除",
    );
    expect(describeDelete({ ...deleted, conflictsWith: ["approver", "student"] }, [], names)).toBe(
      "删除角色「馆员」，从 2 人身上去掉；与审批人、学生的互斥解除",
    );
    expect(describeDelete({ ...before, userCount: 0, conflictsWith: [] }, [], names)).toBe(
      "删除角色「馆员」",
    );
  });
});
