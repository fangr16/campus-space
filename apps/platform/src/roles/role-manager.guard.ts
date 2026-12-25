import type { AuthenticatedRequest } from "@campus/auth";
import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { RolesRepository } from "./roles.repository";

/**
 * Lets only active system administrators manage roles (REQ-M1-01). It asks the database, not
 * the token: someone whose administrator role was just taken away is refused at once, although
 * their token still says otherwise until it expires.
 */
@Injectable()
export class RoleManagerGuard implements CanActivate {
  constructor(private readonly roles: RolesRepository) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { user } = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (user && (await this.roles.isRoleManager(user.sub))) return true;
    throw new ForbiddenException("only system administrators manage roles");
  }
}
