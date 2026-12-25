import type { Permission } from "@campus/contracts";
import { useQuery } from "@tanstack/react-query";
import { useSession } from "../../../lib/app-context";
import { fetchMyPermissions } from "./admin-api";

export const myPermissionsKey = ["m1", "me", "permissions"] as const;

/**
 * What the signed-in user may manage right now, as M1 hears from platform (TASK-040). It only
 * decides which ways in to show: the server checks again on every call. Refetched when the page
 * regains focus, so a role given meanwhile shows up without signing in again.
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
    ready: !query.isPending,
    error: query.error,
    refetch: () => void query.refetch(),
  };
}
