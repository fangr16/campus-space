import {
  type CreateReservationRequest,
  MY_RESERVATIONS_FIRST,
  NextSlotSchema,
  ReservationDtoSchema,
  RoomBuildingsSchema,
  type RoomDto,
  RoomDtoSchema,
  RoomOccupancySchema,
  type RoomQuery,
  RoomScreenSchema,
  RoomSeatsResponseSchema,
  SCREEN_KEY_HEADER,
  SettingDtoSchema,
  ViolationSummarySchema,
} from "@campus/contracts";
import { z } from "zod";
import { api } from "../../lib/app-context";
import type { HistoryCursor } from "./my-reservations.model";
import { collectPages } from "./rooms.model";

/** The largest page the list endpoints accept (`PageQuerySchema`). */
const MAX_PAGE_SIZE = 100;

const RoomListSchema = z.array(RoomDtoSchema);
const ReservationListSchema = z.array(ReservationDtoSchema);
const SettingListSchema = z.array(SettingDtoSchema);

/** Optional `from`/`to` window on list endpoints (REQ-M1-11); both or neither. */
export interface WindowParams {
  from?: string;
  to?: string;
}

function toSearch(values: Record<string, string | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined) params.set(key, value);
  }
  return params.size > 0 ? `?${params.toString()}` : "";
}

/** One page of the rooms (TASK-016) with the total in `meta`. */
export function fetchRoomPage(query: RoomQuery & WindowParams) {
  const suffix = toSearch({
    building: query.building,
    keyword: query.keyword,
    from: query.from,
    to: query.to,
    page: String(query.page),
    pageSize: String(query.pageSize),
  });
  return api.getPage(`/api/m1/rooms${suffix}`, RoomListSchema);
}

/**
 * Every room the caller may use, gathered page by page at the largest page size the server
 * allows. M2's booking form relies on this whole list, as it did before the list was paged.
 */
export function fetchRooms(
  query: Pick<Partial<RoomQuery>, "building" | "keyword"> & WindowParams = {},
): Promise<RoomDto[]> {
  return collectPages((page) => fetchRoomPage({ ...query, page, pageSize: MAX_PAGE_SIZE }));
}

/** Every building with a room the caller may use, for the building filter. */
export function fetchRoomBuildings() {
  return api.get("/api/m1/rooms/buildings", RoomBuildingsSchema);
}

export function fetchRoomSeats(roomId: string, query: { hasPower?: "true" } & WindowParams) {
  const suffix = toSearch({ hasPower: query.hasPower, from: query.from, to: query.to });
  return api.get(
    `/api/m1/rooms/${encodeURIComponent(roomId)}/seats${suffix}`,
    RoomSeatsResponseSchema,
  );
}

/** Free seats per slot over one stretch of a day, for the bars in the time bar. */
export function fetchRoomOccupancy(roomId: string, range: { from: string; to: string }) {
  return api.get(
    `/api/m1/rooms/${encodeURIComponent(roomId)}/occupancy${toSearch(range)}`,
    RoomOccupancySchema,
  );
}

/** Module parameters (maxHours, slot length, timezone) that drive the time bar. */
export function fetchSettings() {
  return api.get("/api/m1/settings", SettingListSchema);
}

export function createReservation(request: CreateReservationRequest) {
  return api.post("/api/m1/reservations", ReservationDtoSchema, request);
}

/** The earliest window of `minutes` the caller could book on the seat, for "再约" (REQ-M1-07). */
export function fetchNextSlot(seatId: string, minutes: number) {
  return api.get(
    `/api/m1/reservations/next-slot${toSearch({ seatId, minutes: String(minutes) })}`,
    NextSlotSchema,
  );
}

/** The latest reservations, or with `cursor` the next older ones (TASK-016). */
export function fetchMyReservations(cursor?: HistoryCursor | null) {
  const suffix = cursor
    ? toSearch({ before: cursor.before, beforeId: cursor.beforeId, limit: String(cursor.limit) })
    : toSearch({ limit: String(MY_RESERVATIONS_FIRST) });
  return api.get(`/api/m1/reservations/me${suffix}`, ReservationListSchema);
}

/** The caller's no-shows in the last 30 days (REQ-M1-06). */
export function fetchMyViolations() {
  return api.get("/api/m1/violations/me", ViolationSummarySchema);
}

export function cancelReservation(id: string) {
  return api.delete(`/api/m1/reservations/${encodeURIComponent(id)}`, ReservationDtoSchema);
}

/** Check in with the code shown on the classroom screen (REQ-M1-05). */
export function checkIn(reservationId: string, code: string) {
  return api.post(
    `/api/m1/reservations/${encodeURIComponent(reservationId)}/check-in`,
    ReservationDtoSchema,
    { code },
  );
}

/** What the classroom screen shows; the screen proves itself with its key, not a session. */
export function fetchScreen(roomId: string, key: string) {
  return api.get(`/api/m1/screens/${encodeURIComponent(roomId)}`, RoomScreenSchema, {
    [SCREEN_KEY_HEADER]: key,
  });
}
