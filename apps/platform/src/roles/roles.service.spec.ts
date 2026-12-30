import { type RoleDto, RoleRule } from "@campus/contracts";
import { describe, expect, it, vi } from "vitest";
import {
  ConflictHeldError,
  InheritAdminError,
  InheritCycleError,
  LastAdminError,
  RoleGoneError,
  RolesConflictError,
  type RolesRepository,
  UnknownRolesError,
  UserNotFoundError,
} from "./roles.repository";
import { RolesService } from "./roles.service";

const role = (patch: Partial<RoleDto> = {}): RoleDto => ({
  code: "librarian",
  name: "图书馆管理员",
  description: null,
  builtIn: false,
  permissions: ["m1.room.manage"],
  inherits: [],
  conflictsWith: [],
  userCount: 2,
  ...patch,
});

const actor = { id: "a1", name: "系统管理员" };

function setup(found: RoleDto | null = role()) {
  const repository = {
    listRoles: vi.fn().mockResolvedValue([role()]),
    findRole: vi.fn().mockResolvedValue(found),
    createRole: vi.fn().mockResolvedValue(role()),
    updateRole: vi.fn().mockResolvedValue(role()),
    deleteRole: vi.fn().mockResolvedValue(2),
    searchUsers: vi.fn().mockResolvedValue([]),
    setUserRoles: vi.fn(),
    permissionsOf: vi.fn().mockResolvedValue(["m1.room.manage"]),
    listAudit: vi.fn().mockResolvedValue([]),
  };
  return {
    service: new RolesService(repository as unknown as RolesRepository),
    repository,
  };
}

const ruleOf = async (promise: Promise<unknown>) => {
  const error = await promise.catch((e: unknown) => e);
  return (error as { getResponse: () => { rule?: string } }).getResponse().rule;
};

const edit = {
  name: "图书馆管理员",
  description: null,
  permissions: ["m1.rules.manage" as const],
  inherits: [],
  conflictsWith: [],
};

describe("RolesService.create", () => {
  it("creates a role with its permissions", async () => {
    const { service, repository } = setup();
    await service.create({ code: "librarian", ...edit }, actor);
    expect(repository.createRole).toHaveBeenCalledWith("librarian", edit, actor);
  });

  it("refuses a built-in code and a code another role has", async () => {
    const { service, repository } = setup();
    expect(await ruleOf(service.create({ code: "admin", ...edit }, actor))).toBe(
      RoleRule.CODE_TAKEN,
    );
    repository.createRole.mockRejectedValueOnce(Object.assign(new Error("dup"), { code: "P2002" }));
    expect(await ruleOf(service.create({ code: "librarian", ...edit }, actor))).toBe(
      RoleRule.CODE_TAKEN,
    );
  });

  it("passes any other database failure on unchanged", async () => {
    const { service, repository } = setup();
    const down = Object.assign(new Error("connection lost"), { code: "P1001" });
    repository.createRole.mockRejectedValueOnce(down);
    await expect(service.create({ code: "librarian", ...edit }, actor)).rejects.toBe(down);
    repository.createRole.mockRejectedValueOnce(null);
    await expect(service.create({ code: "librarian", ...edit }, actor)).rejects.toBeNull();
  });
});

describe("RolesService reads", () => {
  it("lists roles and finds users as the repository answers", async () => {
    const { service, repository } = setup();
    await expect(service.list()).resolves.toEqual([role()]);
    await expect(service.searchUsers("2023")).resolves.toEqual([]);
    expect(repository.searchUsers).toHaveBeenCalledWith("2023");
  });
});

describe("RolesService.update", () => {
  it("changes a created role's name and permissions", async () => {
    const { service, repository } = setup();
    await service.update("librarian", { ...edit, name: "馆员" }, actor);
    expect(repository.updateRole).toHaveBeenCalledWith(
      "librarian",
      { ...edit, name: "馆员" },
      actor,
    );
  });

  it("lets a built-in role change permissions but not its name", async () => {
    const manager = role({ code: "room_manager", name: "教室管理员", builtIn: true });
    const { service, repository } = setup(manager);
    await service.update("room_manager", { ...edit, name: "教室管理员" }, actor);
    expect(repository.updateRole).toHaveBeenCalledOnce();
    expect(await ruleOf(service.update("room_manager", { ...edit, name: "改名" }, actor))).toBe(
      RoleRule.BUILT_IN,
    );
    // A new description is a rename too.
    expect(
      await ruleOf(
        service.update("room_manager", { ...edit, name: "教室管理员", description: "新" }, actor),
      ),
    ).toBe(RoleRule.BUILT_IN);
    expect(repository.updateRole).toHaveBeenCalledOnce();
  });

  it("keeps the administrator role as it is, and answers 404 for an unknown role", async () => {
    const admin = role({ code: "admin", name: "系统管理员", builtIn: true });
    const { service, repository } = setup(admin);
    expect(await ruleOf(service.update("admin", { ...edit, name: "系统管理员" }, actor))).toBe(
      RoleRule.ADMIN_FIXED,
    );
    expect(repository.updateRole).not.toHaveBeenCalled();
    const missing = setup(null);
    await expect(missing.service.update("nope", edit, actor)).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe("RolesService.remove", () => {
  it("deletes a created role and says how many people it was taken from", async () => {
    const { service, repository } = setup();
    await expect(service.remove("librarian", actor)).resolves.toEqual({ removedFrom: 2 });
    expect(repository.deleteRole).toHaveBeenCalledWith("librarian", actor);
  });

  it("never deletes a built-in role", async () => {
    const { service, repository } = setup(role({ code: "approver", builtIn: true }));
    expect(await ruleOf(service.remove("approver", actor))).toBe(RoleRule.BUILT_IN);
    expect(repository.deleteRole).not.toHaveBeenCalled();
  });
});

describe("RolesService.setUserRoles", () => {
  it("turns repository refusals into the answers administrators see", async () => {
    const { service, repository } = setup();
    repository.setUserRoles.mockRejectedValueOnce(new UnknownRolesError(["ghost"]));
    await expect(service.setUserRoles("u1", ["ghost"], actor)).rejects.toMatchObject({
      response: { rule: RoleRule.UNKNOWN_ROLE, codes: ["ghost"] },
    });
    repository.setUserRoles.mockRejectedValueOnce(new LastAdminError());
    expect(await ruleOf(service.setUserRoles("u1", [], actor))).toBe(RoleRule.LAST_ADMIN);
    repository.setUserRoles.mockRejectedValueOnce(
      Object.assign(new Error("fk"), { code: "P2003" }),
    );
    expect(await ruleOf(service.setUserRoles("u1", ["librarian"], actor))).toBe(
      RoleRule.UNKNOWN_ROLE,
    );
    repository.setUserRoles.mockRejectedValueOnce(new UserNotFoundError());
    await expect(service.setUserRoles("nope", [], actor)).rejects.toMatchObject({ status: 404 });
  });

  it("passes any other failure on instead of reporting it as a refused rule", async () => {
    const { service, repository } = setup();
    const down = Object.assign(new Error("connection lost"), { code: "P1001" });
    repository.setUserRoles.mockRejectedValueOnce(down);
    await expect(service.setUserRoles("u1", ["librarian"], actor)).rejects.toBe(down);
    repository.setUserRoles.mockRejectedValueOnce(null);
    await expect(service.setUserRoles("u1", [], actor)).rejects.toBeNull();
  });

  it("reports what a user may do right now", async () => {
    const { service } = setup();
    await expect(service.permissionsOf("u1")).resolves.toEqual({
      userId: "u1",
      permissions: ["m1.room.manage"],
    });
  });
});

describe("RBAC rules (REQ-X-07, TASK-088)", () => {
  it("explains each broken rule in details.rule, with what broke it", async () => {
    const { service, repository } = setup();
    repository.updateRole.mockRejectedValueOnce(new InheritAdminError());
    expect(await ruleOf(service.update("librarian", edit, actor))).toBe(RoleRule.INHERIT_ADMIN);
    repository.updateRole.mockRejectedValueOnce(new InheritCycleError("head"));
    await expect(service.update("librarian", edit, actor)).rejects.toMatchObject({
      status: 409,
      response: { rule: RoleRule.INHERIT_CYCLE, through: "head" },
    });
    repository.createRole.mockRejectedValueOnce(new RolesConflictError([["a", "b"]]));
    await expect(service.create({ code: "librarian", ...edit }, actor)).rejects.toMatchObject({
      response: { rule: RoleRule.ROLES_CONFLICT, pairs: [["a", "b"]] },
    });
    repository.updateRole.mockRejectedValueOnce(new ConflictHeldError([["a", "b"]], ["student"]));
    await expect(service.update("librarian", edit, actor)).rejects.toMatchObject({
      response: { rule: RoleRule.CONFLICT_HELD, users: ["student"] },
    });
    repository.updateRole.mockRejectedValueOnce(new UnknownRolesError(["ghost"]));
    expect(await ruleOf(service.update("librarian", edit, actor))).toBe(RoleRule.UNKNOWN_ROLE);
    // A role deleted by someone else meanwhile is told as gone, not as a failure.
    repository.updateRole.mockRejectedValueOnce(new RoleGoneError());
    await expect(service.update("librarian", edit, actor)).rejects.toMatchObject({ status: 404 });
    repository.deleteRole.mockRejectedValueOnce(new RoleGoneError());
    await expect(service.remove("librarian", actor)).rejects.toMatchObject({ status: 404 });
    repository.setUserRoles.mockRejectedValueOnce(new RolesConflictError([["a", "b"]]));
    expect(await ruleOf(service.setUserRoles("u1", ["a", "b"], actor))).toBe(
      RoleRule.ROLES_CONFLICT,
    );
  });

  it("reads the change log as the repository answers", async () => {
    const { service, repository } = setup();
    await service.audit(50);
    expect(repository.listAudit).toHaveBeenCalledWith(50);
  });
});
