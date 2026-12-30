import type { PermissionClient } from "./permission-client";

/**
 * Stand-in for platform's permission lookup in integration tests: each user id maps to the
 * permissions it holds; users not listed hold `fallback`. Swap entries during a test to see a
 * change apply at once.
 */
export class StaticPermissions implements PermissionClient {
  constructor(
    private readonly byUser: Record<string, string[]> = {},
    private readonly fallback: string[] = [],
  ) {}

  grant(userId: string, permissions: string[]): void {
    this.byUser[userId] = permissions;
  }

  async permissionsOf(userId: string): Promise<string[]> {
    return this.byUser[userId] ?? this.fallback;
  }
}
