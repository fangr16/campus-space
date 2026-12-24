import {
  type AdminRoomChange,
  AdminRoomChangeSchema,
  AdminRoomDetailSchema,
  AdminRoomSchema,
  type AdminViolationQuery,
  AdminViolationSchema,
  HoursImpactSchema,
  type RoomInput,
  type RoomLayoutRequest,
  ScreenLinkSchema,
  SettingDtoSchema,
  type UpdateRoomRequest,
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
