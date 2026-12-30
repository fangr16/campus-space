import { type DynamicModule, Global, Module, type Type } from "@nestjs/common";
import { PermissionChecker, PermissionGuard } from "./permission.guard";
import { HttpPermissionClient, PERMISSIONS, type PermissionClient } from "./permission-client";

export interface PermissionsOptions {
  /** Where permissions come from; platform answers from its own database. Default: ask platform. */
  client?: Type<PermissionClient>;
}

/**
 * Import once per service, next to AuthModule (REQ-X-07, TASK-087). Provides the guard behind
 * `@RequirePermission` and PermissionChecker for checks inside services.
 */
@Global()
@Module({})
export class PermissionsModule {
  static forRoot(options: PermissionsOptions = {}): DynamicModule {
    return {
      module: PermissionsModule,
      providers: [
        { provide: PERMISSIONS, useClass: options.client ?? HttpPermissionClient },
        PermissionGuard,
        PermissionChecker,
      ],
      exports: [PERMISSIONS, PermissionGuard, PermissionChecker],
    };
  }
}
