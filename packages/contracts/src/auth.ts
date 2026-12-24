import { z } from "zod";

/**
 * The built-in roles, shared across modules; M2 and M3 check them by name. Administrators may
 * create further roles (REQ-M1-03), whose codes also travel in tokens. Fine-grained permissions
 * live in platform's role-permission table (REQ-M1-01); M1 asks platform for them on every
 * management call so a change applies at once (TASK-040).
 */
export const Role = {
  STUDENT: "student",
  ROOM_MANAGER: "room_manager",
  OPS_MANAGER: "ops_manager",
  APPROVER: "approver",
  MAINTAINER: "maintainer",
  ADMIN: "admin",
} as const;
export type Role = (typeof Role)[keyof typeof Role];
export const RoleSchema = z.enum(Object.values(Role) as [Role, ...Role[]]);

/** A role code, built-in or created: lower-case letters, digits and underscores. */
export const RoleCodeSchema = z
  .string()
  .regex(/^[a-z][a-z0-9_]{1,31}$/, "lower-case letters, digits and underscores, 2 to 32");

/**
 * Claims carried in every access token issued by platform. `roles` holds built-in and created
 * role codes and may be empty: a user without any role is an ordinary user.
 */
export const JwtPayloadSchema = z.object({
  sub: z.string().min(1),
  username: z.string().min(1),
  displayName: z.string().min(1),
  roles: z.array(RoleCodeSchema).max(50),
  departmentId: z.string().nullable().default(null),
});
export type JwtPayload = z.infer<typeof JwtPayloadSchema>;

export const LoginRequestSchema = z.object({
  username: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(128),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const LoginResponseSchema = z.object({
  accessToken: z.string().min(1),
  expiresIn: z.string().min(1),
  user: JwtPayloadSchema,
});
export type LoginResponse = z.infer<typeof LoginResponseSchema>;

/** Header carrying the shared secret for service-to-service calls (ADR-0003). */
export const INTERNAL_TOKEN_HEADER = "x-internal-token";

/** Internal platform lookup; false also covers unknown and inactive users. */
export const MaintainerLookupSchema = z.object({
  id: z.string(),
  eligible: z.boolean(),
});
export type MaintainerLookup = z.infer<typeof MaintainerLookupSchema>;
