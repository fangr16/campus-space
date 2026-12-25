import type { AuthenticatedRequest } from "@campus/auth";
import { PERMISSIONS_UNAVAILABLE, type Permission } from "@campus/contracts";
import {
  applyDecorators,
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  ServiceUnavailableException,
  SetMetadata,
  UseGuards,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import {
  PERMISSIONS,
  type PermissionClient,
  PermissionsUnavailableError,
} from "./permission-client";

const PERMISSION_KEY = "m1:permission";

/**
 * Lets a call through only if the caller holds `permission` right now (REQ-M1-03, TASK-040):
 * platform is asked every time, so the token's roles do not matter. When platform cannot be
 * asked the call is refused with 503 rather than guessed.
 */
@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(PERMISSIONS) private readonly permissions: PermissionClient,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const needed = this.reflector.getAllAndOverride<Permission | undefined>(PERMISSION_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!needed) return true;
    const { user } = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!user) throw new ForbiddenException("this call needs a signed-in user");
    const held = await holdings(this.permissions, user.sub);
    if (!held.includes(needed)) throw new ForbiddenException(`requires permission ${needed}`);
    return true;
  }
}

/** The caller's permissions, or 503 when platform cannot say. */
export async function holdings(permissions: PermissionClient, userId: string): Promise<string[]> {
  try {
    return await permissions.permissionsOf(userId);
  } catch (error: unknown) {
    if (error instanceof PermissionsUnavailableError) {
      throw new ServiceUnavailableException({
        message: "permissions cannot be checked right now",
        rule: PERMISSIONS_UNAVAILABLE,
      });
    }
    throw error;
  }
}

/** Marks a controller or a route as needing `permission`, checked by PermissionGuard. */
export const RequirePermission = (permission: Permission) =>
  applyDecorators(SetMetadata(PERMISSION_KEY, permission), UseGuards(PermissionGuard));
