# packages/auth

Shared layer D-1 (identity and access) as a library. Token issuing lives in
`apps/platform`; every service verifies tokens here. Owner: module group 2 (see ADR-0001).

## Owns

- `AuthModule.forRoot({ jwtSecret, internalToken })` installs `JwtAuthGuard` globally: every
  route is denied unless it is `@Public()`, `@Internal()` or the caller has a valid token.
- `PermissionsModule.forRoot()` and `@RequirePermission(...)`: who may do what is a permission
  platform reports on every call (RBAC, ADR-0031); any one of several listed is enough.
  `PermissionChecker` answers the same inside services. Platform passes its own source.
- `@Internal()` accepts service-to-service calls carrying `x-internal-token`.
- `@CurrentUser()` injects the verified `JwtPayload`.

## Rules

- Secrets come from the service's environment; this package never reads `.env` itself.
- The guard verifies signature, expiry and payload shape (`JwtPayloadSchema`). A token that
  parses but has an unknown role is rejected.
- Internal calls are not users: `@RequirePermission()` never passes an internal request.
- Never authorize by role name; role codes in tokens are for display only.
- A route's own `@RequirePermission` replaces its controller's; one request asks platform once.
