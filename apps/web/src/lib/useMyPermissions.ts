import { MyPermissionsSchema, type Permission } from "@campus/contracts";
import { useQuery } from "@tanstack/react-query";
import { api, useSession } from "./app-context";

export const myPermissionsKey = ["platform", "me", "permissions"] as const;

/** Everything the signed-in user may do right now, in every module (REQ-X-07). */
export function fetchMyPermissions() {
  return api.get("/api/platform/me/permissions", MyPermissionsSchema);
}

/**
 * What the signed-in user may do right now, as platform says (REQ-X-07). Pages use it only to
 * decide which ways in to show: every service checks again on each call. Refetched when the
 * page regains focus, so a role given meanwhile shows up without signing in again.
 */
export function useMyPermissions() {
  const signedIn = Boolean(useSession());
  const query = useQuery({
    queryKey: myPermissionsKey,
    queryFn: fetchMyPermissions,
    enabled: signedIn,
    staleTime: 15_000,
    // The app turns this off by default; a role given meanwhile must show up when they return.
    refetchOnWindowFocus: true,
    retry: false,
  });
  const permissions = query.data?.permissions ?? [];
  return {
    permissions,
    has: (permission: Permission) => permissions.includes(permission),
    /** True when the user holds at least one of `wanted`. */
    hasAny: (wanted: readonly Permission[]) => wanted.some((p) => permissions.includes(p)),
    ready: !query.isPending,
    error: query.error,
    refetch: () => void query.refetch(),
  };
}
