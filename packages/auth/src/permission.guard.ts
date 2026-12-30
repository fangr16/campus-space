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
import type { AuthenticatedRequest } from "./decorators";
import {
  PERMISSIONS,
  type PermissionClient,
  PermissionsUnavailableError,
} from "./permission-client";

/** Metadata key under which `@RequirePermission` records what a route accepts. */
export const PERMISSION_KEY = "campus:permission";

/** Where a request keeps platform's answer, so a controller and a route guard ask only once. */
const HELD = Symbol("campus:held-permissions");
type CheckedRequest = AuthenticatedRequest & { [HELD]?: Promise<string[]> };

/**
 * Lets a call through only if the caller holds `permission` right now (REQ-X-07, TASK-087):
 * platform is asked every time and the token's roles are never consulted, so a created role
 * works like a built-in one. When platform cannot be asked the call is refused with 503.
 */
@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(PERMISSIONS) private readonly permissions: PermissionClient,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const needed = this.reflector.getAllAndOverride<Permission[] | undefined>(PERMISSION_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!needed || needed.length === 0) return true;
    const request = context.switchToHttp().getRequest<CheckedRequest>();
    const { user } = request;
    if (!user) throw new ForbiddenException("this call needs a signed-in user");
    request[HELD] ??= holdings(this.permissions, user.sub);
    const held = await request[HELD];
    if (!needed.some((permission) => held.includes(permission))) {
      throw new ForbiddenException(
        needed.length === 1
          ? `requires permission ${needed[0]}`
          : `requires one of ${needed.join(", ")}`,
      );
    }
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

/**
 * Marks a controller or a route as needing a permission, checked by PermissionGuard. Given
 * several, any one of them is enough (a page that reads rooms serves whoever edits any part).
 * A route's own marking replaces its controller's.
 */
export const RequirePermission = (...permissions: [Permission, ...Permission[]]) =>
  applyDecorators(SetMetadata(PERMISSION_KEY, permissions), UseGuards(PermissionGuard));

/**
 * Permission checks inside a service, for decisions a route guard cannot make alone (which
 * rooms or tickets someone may see). Same source and same 503 as PermissionGuard.
 */
@Injectable()
export class PermissionChecker {
  constructor(@Inject(PERMISSIONS) private readonly permissions: PermissionClient) {}

  /** Everything the user may do right now. */
  of(userId: string): Promise<string[]> {
    return holdings(this.permissions, userId);
  }

  async has(userId: string, permission: Permission): Promise<boolean> {
    return (await this.of(userId)).includes(permission);
  }
}
