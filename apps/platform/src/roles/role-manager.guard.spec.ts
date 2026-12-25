import type { ExecutionContext } from "@nestjs/common";
import { ForbiddenException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { RoleManagerGuard } from "./role-manager.guard";
import type { RolesRepository } from "./roles.repository";

const contextFor = (user?: { sub: string }) =>
  ({ switchToHttp: () => ({ getRequest: () => ({ user }) }) }) as unknown as ExecutionContext;

function guardWith(isManager: boolean) {
  const roles = { isRoleManager: vi.fn().mockResolvedValue(isManager) };
  return { guard: new RoleManagerGuard(roles as unknown as RolesRepository), roles };
}

describe("RoleManagerGuard (TASK-040)", () => {
  it("lets through whoever the database says is an active administrator", async () => {
    const { guard, roles } = guardWith(true);
    await expect(guard.canActivate(contextFor({ sub: "u1" }))).resolves.toBe(true);
    expect(roles.isRoleManager).toHaveBeenCalledWith("u1");
  });

  it("refuses everyone else, and a request without a user without asking", async () => {
    const { guard, roles } = guardWith(false);
    await expect(guard.canActivate(contextFor({ sub: "u2" }))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    roles.isRoleManager.mockClear();
    await expect(guard.canActivate(contextFor())).rejects.toBeInstanceOf(ForbiddenException);
    expect(roles.isRoleManager).not.toHaveBeenCalled();
  });
});
