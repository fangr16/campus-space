import type { PermissionClient } from "../src/permissions/permission-client";

/**
 * Stand-in for platform's permission lookup in integration tests: each user id maps to the
 * permissions it holds. Swap entries during a test to see a change apply at once.
 */
export class StaticPermissions implements PermissionClient {
  constructor(private readonly byUser: Record<string, string[]> = {}) {}

  grant(userId: string, permissions: string[]): void {
    this.byUser[userId] = permissions;
  }

  async permissionsOf(userId: string): Promise<string[]> {
    return this.byUser[userId] ?? [];
  }
}
