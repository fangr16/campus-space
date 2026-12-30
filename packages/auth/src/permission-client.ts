import { INTERNAL_TOKEN_HEADER, UserPermissionsSchema } from "@campus/contracts";
import { Inject, Injectable } from "@nestjs/common";
import { z } from "zod";
import { AUTH_OPTIONS, type AuthOptions } from "./auth-options";

/** Injection token for the port to platform's permission lookup; tests replace it. */
export const PERMISSIONS = Symbol("PERMISSIONS");

export interface PermissionClient {
  /** What the user may do right now, as platform says; empty for unknown or disabled users. */
  permissionsOf(userId: string): Promise<string[]>;
}

/** Platform could not be asked or gave an answer the service cannot read; the call must wait. */
export class PermissionsUnavailableError extends Error {}

const LOOKUP_TIMEOUT_MS = 2_000;
const ENVELOPE = z.object({ success: z.literal(true), data: UserPermissionsSchema });

/**
 * Asks platform on every call that needs a permission (组长 2026-12-24: 立刻生效), with the
 * service token. Nothing is cached, so a role or permission removed a moment ago is refused.
 */
@Injectable()
export class HttpPermissionClient implements PermissionClient {
  constructor(@Inject(AUTH_OPTIONS) private readonly auth: AuthOptions) {}

  async permissionsOf(userId: string): Promise<string[]> {
    const base = process.env.PLATFORM_BASE_URL;
    if (!base) throw new PermissionsUnavailableError("PLATFORM_BASE_URL is not configured");
    const url = `${base}/api/platform/users/internal/${encodeURIComponent(userId)}/permissions`;
    let response: Response;
    try {
      response = await fetch(url, {
        headers: { [INTERNAL_TOKEN_HEADER]: this.auth.internalToken },
        // Never follow a redirect: it would carry the internal token to another address.
        redirect: "error",
        signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
      });
    } catch {
      throw new PermissionsUnavailableError("platform cannot be reached");
    }
    if (!response.ok) throw new PermissionsUnavailableError(`platform answered ${response.status}`);
    const body = ENVELOPE.safeParse(await response.json().catch(() => null));
    if (!body.success)
      throw new PermissionsUnavailableError("platform answered in an unknown shape");
    return body.data.data.permissions;
  }
}
