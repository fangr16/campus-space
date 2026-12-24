import {
  type AdminRoomChange,
  AdminRoomChangeSchema,
  AdminRoomDetailSchema,
  AdminRoomSchema,
  type AdminViolationQuery,
  AdminViolationSchema,
  type CreateRoleRequest,
  DeleteRoleResultSchema,
  HoursImpactSchema,
  MyPermissionsSchema,
  RoleDtoSchema,
  type RoomInput,
  type RoomLayoutRequest,
  ScreenLinkSchema,
  SettingDtoSchema,
  type UpdateRoleRequest,
  type UpdateRoomRequest,
  UserSummarySchema,
  VoidViolationsResultSchema,
} from "@campus/contracts";
import { z } from "zod";
import { api } from "../../../lib/app-context";

/* Management calls (TASK-014); the server answers 403 to anyone but managers and admins. */

const AdminRoomListSchema = z.array(AdminRoomSchema);
const ViolationListSchema = z.array(AdminViolationSchema);

const roomPath = (id: string, suffix = "") =>
  `/api/m1/admin/rooms/${encodeURIComponent(id)}${suffix}`;

export const adminKeys = {
  rooms: ["m1", "admin", "rooms"] as const,
  room: (id: string) => ["m1", "admin", "rooms", id] as const,
  violations: (query: AdminViolationQuery) => ["m1", "admin", "violations", query] as const,
};

export function fetchAdminRooms() {
  return api.get("/api/m1/admin/rooms", AdminRoomListSchema);
}

export function fetchAdminRoom(id: string) {
  return api.get(roomPath(id), AdminRoomDetailSchema);
}

export function createRoom(input: RoomInput): Promise<AdminRoomChange> {
  return api.post("/api/m1/admin/rooms", AdminRoomChangeSchema, input);
}

export function updateRoom(id: string, request: UpdateRoomRequest): Promise<AdminRoomChange> {
  return api.put(roomPath(id), AdminRoomChangeSchema, request);
}

/** How many bookings new opening hours would cancel, asked before saving them. */
export function fetchHoursImpact(id: string, hours: { openFrom: string; openTo: string }) {
  const query = new URLSearchParams({ openFrom: hours.openFrom, openTo: hours.openTo });
  return api.get(roomPath(id, `/hours-impact?${query}`), HoursImpactSchema);
}

export function saveLayout(id: string, request: RoomLayoutRequest): Promise<AdminRoomChange> {
  return api.put(roomPath(id, "/layout"), AdminRoomChangeSchema, request);
}

export function retireRoom(id: string, version: number): Promise<AdminRoomChange> {
  return api.post(roomPath(id, "/retire"), AdminRoomChangeSchema, { version });
}

export function restoreRoom(id: string, version: number): Promise<AdminRoomChange> {
  return api.post(roomPath(id, "/restore"), AdminRoomChangeSchema, { version });
}

/** A new classroom screen link; the answer is the only place its key ever appears. */
export function issueScreen(id: string) {
  return api.post(roomPath(id, "/screen"), ScreenLinkSchema, {});
}

export function fetchViolations(query: AdminViolationQuery) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (value) params.set(key, value);
  const suffix = params.size > 0 ? `?${params.toString()}` : "";
  return api.get(`/api/m1/admin/violations${suffix}`, ViolationListSchema);
}

export function voidViolations(ids: string[], reason: string) {
  return api.post("/api/m1/admin/violations/void", VoidViolationsResultSchema, { ids, reason });
}

/** System administrators only (组长 2026-12-23). */
export function updateSetting(key: string, value: string) {
  return api.put(`/api/m1/settings/${encodeURIComponent(key)}`, SettingDtoSchema, { value });
}

/** What the caller may manage in M1 right now (TASK-040). */
export function fetchMyPermissions() {
  return api.get("/api/m1/me/permissions", MyPermissionsSchema);
}

/* Roles live in platform; only system administrators get past its checks (REQ-M1-01). */

const RoleListSchema = z.array(RoleDtoSchema);
const UserListSchema = z.array(UserSummarySchema);
const rolePath = (code: string) => `/api/platform/roles/${encodeURIComponent(code)}`;

export const roleKeys = {
  roles: ["platform", "roles"] as const,
  users: (q: string) => ["platform", "users", q] as const,
};

export function fetchRoles() {
  return api.get("/api/platform/roles", RoleListSchema);
}

export function createRole(request: CreateRoleRequest) {
  return api.post("/api/platform/roles", RoleDtoSchema, request);
}

export function updateRole(code: string, request: UpdateRoleRequest) {
  return api.put(rolePath(code), RoleDtoSchema, request);
}

export function deleteRole(code: string) {
  return api.delete(rolePath(code), DeleteRoleResultSchema);
}

export function searchUsers(q: string) {
  return api.get(`/api/platform/users?${new URLSearchParams({ q })}`, UserListSchema);
}

export function setUserRoles(id: string, roles: string[]) {
  return api.put(`/api/platform/users/${encodeURIComponent(id)}/roles`, UserSummarySchema, {
    roles,
  });
}
