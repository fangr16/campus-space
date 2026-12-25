import { z } from "zod";
import { PageQuerySchema } from "./envelope";
import { SeatStatusSourceSchema } from "./seat-status";

/** "HH:mm" 24-hour clock, used for room opening hours (REQ-M1-02). */
export const ClockTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "expected HH:mm");

/**
 * Floor-plan coordinates (REQ-M1-10). Rooms are abstract grids: (0,0) is the top-left corner,
 * x grows to the right and y downwards, one unit is roughly one desk width. Nothing here is
 * measured in metres; the layout only has to be true to the relative positions.
 */
export const GridCoordinateSchema = z.number().int().nonnegative();

export const RoomDtoSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  building: z.string(),
  floor: z.number().int(),
  openFrom: ClockTimeSchema,
  openTo: ClockTimeSchema,
  /** null means campus-wide; a value restricts the room to that department (REQ-M1-02). */
  departmentId: z.string().nullable(),
  isActive: z.boolean(),
  seatCount: z.number().int().nonnegative(),
  /** Floor-plan size in grid units (REQ-M1-10). */
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  /** Seats with no status anywhere in the requested window; only with `from`/`to` (REQ-M1-11). */
  freeSeatCount: z.number().int().nonnegative().optional(),
});
export type RoomDto = z.infer<typeof RoomDtoSchema>;

/**
 * What one seat means to the caller at the start of a requested window (REQ-M1-11).
 * `RESERVED` is another student's reservation, `BLOCKED` an M2 booking or M3 repair, `MINE`
 * the caller's own reservation (with its id in `refId` so it can be cancelled in place).
 * `source` is the X-3 provenance of the occupying status row. A `FREE` seat may still be
 * taken later inside the window; `freeUntil` then says when.
 */
export const SeatAvailabilityState = {
  FREE: "FREE",
  RESERVED: "RESERVED",
  BLOCKED: "BLOCKED",
  MINE: "MINE",
} as const;
export type SeatAvailabilityState =
  (typeof SeatAvailabilityState)[keyof typeof SeatAvailabilityState];
export const SeatAvailabilityStateSchema = z.enum(
  Object.values(SeatAvailabilityState) as [SeatAvailabilityState, ...SeatAvailabilityState[]],
);

export const SeatAvailabilitySchema = z.object({
  state: SeatAvailabilityStateSchema,
  source: SeatStatusSourceSchema.optional(),
  refId: z.string().optional(),
  /** End of the occupying status, so the UI can say "until 12:00". */
  until: z.string().datetime().optional(),
  /** For a FREE seat: start of the next status inside the window; absent means free throughout. */
  freeUntil: z.string().datetime().optional(),
});
export type SeatAvailability = z.infer<typeof SeatAvailabilitySchema>;

export const SeatDtoSchema = z.object({
  id: z.string(),
  roomId: z.string(),
  code: z.string(),
  /** Position on the floor plan (REQ-M1-10). */
  x: GridCoordinateSchema,
  y: GridCoordinateSchema,
  /**
   * Within reach of a power outlet (REQ-M1-09). Since REQ-M1-10 this is derived from the
   * room's outlets and their range, never stored by hand.
   */
  hasPowerOutlet: z.boolean(),
  isActive: z.boolean(),
  /** Only present when the seats were requested for a window (REQ-M1-11). */
  availability: SeatAvailabilitySchema.optional(),
});
export type SeatDto = z.infer<typeof SeatDtoSchema>;

export const PowerOutletKind = {
  /** Wall or floor socket at a fixed point. */
  FIXED: "FIXED",
  /** Overhead or desk rail: a longer reach, modelled by a larger range. */
  RAIL: "RAIL",
} as const;
export type PowerOutletKind = (typeof PowerOutletKind)[keyof typeof PowerOutletKind];
export const PowerOutletKindSchema = z.enum(
  Object.values(PowerOutletKind) as [PowerOutletKind, ...PowerOutletKind[]],
);

/** A power outlet on the floor plan; seats within `range` grid units can use it. */
export const PowerOutletDtoSchema = z.object({
  id: z.string(),
  roomId: z.string(),
  code: z.string(),
  kind: PowerOutletKindSchema,
  x: GridCoordinateSchema,
  y: GridCoordinateSchema,
  /** Reach in grid units (Euclidean distance, inclusive). */
  range: z.number().int().positive(),
});
export type PowerOutletDto = z.infer<typeof PowerOutletDtoSchema>;

/** Anything with a position on the floor plan. */
export interface GridPoint {
  x: number;
  y: number;
}

/** Squared Euclidean distance in grid units; integers in, integer out, no rounding. */
export function squaredDistance(a: GridPoint, b: GridPoint): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

/**
 * True when the seat lies within the outlet's reach, boundary included (REQ-M1-10). Shared so
 * the server's power flag and the management editor's preview can never disagree.
 */
export function isCoveredBy(seat: GridPoint, outlet: GridPoint & { range: number }): boolean {
  return squaredDistance(seat, outlet) <= outlet.range * outlet.range;
}

/** Longest window a list endpoint answers for; wider spans would scan a room's whole history. */
export const MAX_WINDOW_HOURS = 24;

/**
 * Optional window on list endpoints (REQ-M1-11): both bounds or neither, `to` after `from`
 * and at most `MAX_WINDOW_HOURS` later. With a window the response carries per-seat
 * availability and per-room free counts.
 */
const windowQueryFields = {
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
};

function checkWindow(value: { from?: string; to?: string }, ctx: z.RefinementCtx): void {
  if ((value.from === undefined) !== (value.to === undefined)) {
    ctx.addIssue({ code: "custom", message: "from and to must be given together", path: ["to"] });
    return;
  }
  if (value.from === undefined || value.to === undefined) return;
  const span = new Date(value.to).getTime() - new Date(value.from).getTime();
  if (span <= 0) {
    ctx.addIssue({ code: "custom", message: "to must be after from", path: ["to"] });
  } else if (span > MAX_WINDOW_HOURS * 3_600_000) {
    ctx.addIssue({
      code: "custom",
      message: `window must not exceed ${MAX_WINDOW_HOURS} hours`,
      path: ["to"],
    });
  }
}

/** Rooms per page of the students' room list (组长 2026-12-24: 每页 20 间). */
export const ROOMS_PAGE_SIZE = 20;
/** Highest page asked for; far beyond any campus, low enough that the offset stays an integer. */
export const MAX_ROOM_PAGE = 10_000;

/**
 * Query string for GET /api/m1/rooms. All fields optional; strings are coerced. One page of the
 * rooms comes back with `meta` {total, page, pageSize} in the envelope (TASK-016); page and
 * pageSize default to 1 and 20, pageSize at most 100.
 */
export const RoomQuerySchema = z
  .object({
    building: z.string().trim().min(1).max(50).optional(),
    keyword: z.string().trim().min(1).max(50).optional(),
    ...windowQueryFields,
    ...PageQuerySchema.shape,
    page: z.coerce.number().int().positive().max(MAX_ROOM_PAGE).default(1),
  })
  .superRefine(checkWindow);
export type RoomQuery = z.infer<typeof RoomQuerySchema>;

/** GET /api/m1/rooms/buildings: every building with a room the caller may use, in order. */
export const RoomBuildingsSchema = z.array(z.string());

const booleanFromQuery = z
  .union([z.boolean(), z.enum(["true", "false", "1", "0"])])
  .transform((v) => v === true || v === "true" || v === "1");

/** Query string for GET /api/m1/rooms/:id/seats. */
export const SeatQuerySchema = z
  .object({
    hasPower: booleanFromQuery.optional(),
    ...windowQueryFields,
  })
  .superRefine(checkWindow);
export type SeatQuery = z.infer<typeof SeatQuerySchema>;

/**
 * Query string for GET /api/m1/rooms/:id/occupancy: the stretch of one day to count, usually
 * opening to closing time as the client computes it in the room's zone. Both bounds required.
 */
export const OccupancyQuerySchema = z
  .object({
    from: z.string().datetime({ offset: true }),
    to: z.string().datetime({ offset: true }),
  })
  .superRefine(checkWindow);
export type OccupancyQuery = z.infer<typeof OccupancyQuerySchema>;

/** Free seats in one reservation slot: seats with no status touching [from, to). */
export const SlotOccupancySchema = z.object({
  from: z.string().datetime(),
  to: z.string().datetime(),
  free: z.number().int().nonnegative(),
});
export type SlotOccupancy = z.infer<typeof SlotOccupancySchema>;

/** Per-slot free counts that the time bar draws as small bars (REQ-M1-13, design B). */
export const RoomOccupancySchema = z.object({
  roomId: z.string(),
  seatCount: z.number().int().nonnegative(),
  slots: z.array(SlotOccupancySchema),
});
export type RoomOccupancy = z.infer<typeof RoomOccupancySchema>;

export const RoomSeatsResponseSchema = z.object({
  room: RoomDtoSchema,
  seats: z.array(SeatDtoSchema),
  /** Every outlet of the room, regardless of the seat filter, so the map can draw them all. */
  outlets: z.array(PowerOutletDtoSchema),
  /** Echo of the requested window (UTC instants) when availability was computed. */
  window: z.object({ from: z.string().datetime(), to: z.string().datetime() }).optional(),
});
export type RoomSeatsResponse = z.infer<typeof RoomSeatsResponseSchema>;

/** Internal M1 lookup for validating a report without cross-schema reads. */
export const RoomLookupSchema = z.object({
  id: z.string(),
  seatIds: z.array(z.string()),
});
export type RoomLookup = z.infer<typeof RoomLookupSchema>;

/**
 * Versioned internal room lookup for consumers that validate a booking (REQ-D2-02,
 * REQ-M2-02). Extends v1 additively so existing consumers can keep reading the original
 * fields while booking validation receives the active room's capacity and opening hours.
 */
export const RoomLookupV2Schema = RoomLookupSchema.extend({
  isActive: z.boolean(),
  seatCount: z.number().int().nonnegative(),
  openFrom: ClockTimeSchema,
  openTo: ClockTimeSchema,
}).refine((room) => room.seatCount === room.seatIds.length, {
  message: "seatCount must match seatIds length",
  path: ["seatCount"],
});
export type RoomLookupV2 = z.infer<typeof RoomLookupV2Schema>;

/* ----------------------------------------------------------------------------------------- */
/* Reservations (REQ-M1-04)                                                                   */
/* ----------------------------------------------------------------------------------------- */

export const ReservationStatus = {
  BOOKED: "BOOKED",
  CANCELLED: "CANCELLED",
} as const;
export type ReservationStatus = (typeof ReservationStatus)[keyof typeof ReservationStatus];
export const ReservationStatusSchema = z.enum(
  Object.values(ReservationStatus) as [ReservationStatus, ...ReservationStatus[]],
);

/**
 * Rule names returned in `error.details.rule` when a reservation is refused, so the UI can
 * explain which rule was broken without parsing messages.
 */
export const ReservationRule = {
  WHOLE_HOUR: "whole-hour",
  DURATION: "duration",
  OPENING_HOURS: "opening-hours",
  IN_THE_PAST: "in-the-past",
  USER_OVERLAP: "user-overlap",
  SEAT_OVERLAP: "seat-overlap",
  NOT_BOOKED: "not-booked",
  /** Cancelling: the reservation started and its check-in has closed (REQ-M1-04). */
  ALREADY_STARTED: "already-started",
  /** The slot started so long ago that check-in has closed; booking it would be a no-show. */
  BOOKING_CLOSED: "booking-closed",
  /** The start is further ahead than `reservation.bookAheadDays` allows. */
  TOO_FAR_AHEAD: "too-far-ahead",
  /** The caller already holds `reservation.maxUpcoming` reservations that have not started. */
  TOO_MANY_UPCOMING: "too-many-upcoming",
  /** The room is under repair or booked as a whole; `details.blockedBy` names the source. */
  SEAT_BLOCKED: "seat-blocked",
  /** Check-in (REQ-M1-05): opens 15 minutes before the start and closes 15 minutes after. */
  CHECK_IN_NOT_OPEN: "check-in-not-open",
  CHECK_IN_CLOSED: "check-in-closed",
  ALREADY_CHECKED_IN: "already-checked-in",
  /** The room has no classroom screen set up, so no code exists to check in with. */
  CHECK_IN_UNAVAILABLE: "check-in-unavailable",
  WRONG_CODE: "wrong-code",
  /** The code was valid earlier today; the screen has moved on to a newer one. */
  CODE_EXPIRED: "code-expired",
  /** Too many wrong codes in a row; `details.lockedUntil` says when trying is allowed again. */
  CHECK_IN_LOCKED: "check-in-locked",
} as const;
export type ReservationRule = (typeof ReservationRule)[keyof typeof ReservationRule];

/**
 * Values of `ReservationDto.cancelReason`: the student cancelled, the room was taken offline by
 * a repair (M3) or a whole-room booking (M2), or a manager retired the room or the seat or moved
 * its opening hours off the booking (REQ-M1-02), none of which counts as a no-show; or nobody
 * checked in within 15 minutes of the start (REQ-M1-06), which records one violation.
 */
export const ReservationCancelReason = {
  USER: "user",
  ROOM_REPAIR: "room-repair",
  ROOM_BOOKING: "room-booking",
  RETIRED: "retired",
  HOURS_CHANGED: "hours-changed",
  NO_SHOW: "no-show",
} as const;
export type ReservationCancelReason =
  (typeof ReservationCancelReason)[keyof typeof ReservationCancelReason];

export const CreateReservationRequestSchema = z.object({
  seatId: z.string().min(1).max(100),
  from: z.string().datetime({ offset: true }),
  to: z.string().datetime({ offset: true }),
});
export type CreateReservationRequest = z.infer<typeof CreateReservationRequestSchema>;

/** "我的预约" shows this many first, then this many more each time (组长 2026-12-24). */
export const MY_RESERVATIONS_FIRST = 100;
export const MY_RESERVATIONS_MORE = 50;

/**
 * GET /api/m1/reservations/me?limit=&before=&beforeId= (TASK-016): the caller's reservations,
 * latest start first, at most `limit` (default 100). `before` and `beforeId` name the last one
 * already shown; only reservations after it in that order come back, so two that start at the
 * same moment are neither skipped nor repeated. A shorter answer than `limit` is the end.
 */
export const MyReservationsQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(MY_RESERVATIONS_FIRST).default(MY_RESERVATIONS_FIRST),
    before: z.string().datetime({ offset: true }).optional(),
    beforeId: z.string().min(1).max(100).optional(),
  })
  .refine((q) => (q.before === undefined) === (q.beforeId === undefined), {
    message: "before and beforeId come together",
    path: ["beforeId"],
  });
export type MyReservationsQuery = z.infer<typeof MyReservationsQuerySchema>;

/**
 * GET /api/m1/reservations/next-slot?seatId=&minutes= (REQ-M1-07 再次预约): the earliest window
 * of `minutes` the caller could book on the seat. The server caps `minutes` at the longest
 * reservation allowed and rounds it down to whole slots.
 */
export const NextSlotQuerySchema = z.object({
  seatId: z.string().min(1).max(100),
  minutes: z.coerce
    .number()
    .int()
    .positive()
    .max(24 * 60),
});
export type NextSlotQuery = z.infer<typeof NextSlotQuerySchema>;

/** `slot` is null when the seat has no such window within the book-ahead days. */
export const NextSlotSchema = z.object({
  slot: z.object({ from: z.string().datetime(), to: z.string().datetime() }).nullable(),
});
export type NextSlot = z.infer<typeof NextSlotSchema>;

export const ReservationDtoSchema = z.object({
  id: z.string(),
  seatId: z.string(),
  seatCode: z.string(),
  roomId: z.string(),
  roomCode: z.string(),
  roomName: z.string(),
  userId: z.string(),
  from: z.string().datetime(),
  to: z.string().datetime(),
  status: ReservationStatusSchema,
  cancelReason: z.string().nullable(),
  /** When the student checked in at the seat (REQ-M1-05); null until then. */
  checkedInAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
  /** Only on a no-show: true once a manager voided its violation (REQ-M1-06). */
  violationVoided: z.boolean().optional(),
});
export type ReservationDto = z.infer<typeof ReservationDtoSchema>;

/** Days counted by GET /api/m1/violations/me. Violations are recorded only (REQ-M1-06). */
export const VIOLATION_WINDOW_DAYS = 30;

/** GET /api/m1/violations/me: the caller's no-shows within the last `days` days. */
export const ViolationSummarySchema = z.object({
  count: z.number().int().nonnegative(),
  days: z.number().int().positive(),
});
export type ViolationSummary = z.infer<typeof ViolationSummarySchema>;

/** Body of POST /api/m1/reservations/:id/check-in: the code shown on the classroom screen. */
export const CheckInRequestSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "the code is six digits"),
});
export type CheckInRequest = z.infer<typeof CheckInRequestSchema>;

/** Header carrying a classroom screen's key; the key never travels in a URL the server logs. */
export const SCREEN_KEY_HEADER = "x-screen-key";

/**
 * What GET /api/m1/screens/:roomId gives the classroom screen (REQ-M1-05): the current check-in
 * code, when it is replaced, and how many seats are free right now. Opened with the room's
 * screen key, never with a user session.
 */
export const RoomScreenSchema = z.object({
  roomId: z.string(),
  roomCode: z.string(),
  roomName: z.string(),
  code: z.string().regex(/^\d{6}$/),
  validUntil: z.string().datetime(),
  seatCount: z.number().int().nonnegative(),
  freeNow: z.number().int().nonnegative(),
});
export type RoomScreen = z.infer<typeof RoomScreenSchema>;

/* ----------------------------------------------------------------------------------------- */
/* Module settings (REQ-M1-01, REQ-M1-04 "参数可调")                                           */
/* ----------------------------------------------------------------------------------------- */

export const SettingKey = {
  RESERVATION_MAX_HOURS: "reservation.maxHours",
  RESERVATION_SLOT_MINUTES: "reservation.slotMinutes",
  ROOM_TIMEZONE: "room.timezone",
  /** How many days, today included, a student may book in (default 3: today to the day after tomorrow). */
  RESERVATION_BOOK_AHEAD_DAYS: "reservation.bookAheadDays",
  /** How many not-yet-started reservations one student may hold at once (default 3). */
  RESERVATION_MAX_UPCOMING: "reservation.maxUpcoming",
} as const;
export type SettingKey = (typeof SettingKey)[keyof typeof SettingKey];

export const SettingDtoSchema = z.object({
  key: z.string(),
  value: z.string(),
  updatedAt: z.string().datetime(),
});
export type SettingDto = z.infer<typeof SettingDtoSchema>;

export const UpdateSettingRequestSchema = z.object({
  value: z.string().trim().min(1).max(100),
});
export type UpdateSettingRequest = z.infer<typeof UpdateSettingRequestSchema>;
