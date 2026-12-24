import {
  type CreateReservationRequest,
  NextSlotSchema,
  ReservationDtoSchema,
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

export function fetchRooms(query: RoomQuery & WindowParams) {
  const suffix = toSearch({
    building: query.building,
    keyword: query.keyword,
    from: query.from,
    to: query.to,
  });
  return api.get(`/api/m1/rooms${suffix}`, RoomListSchema);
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

export function fetchMyReservations() {
  return api.get("/api/m1/reservations/me", ReservationListSchema);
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
