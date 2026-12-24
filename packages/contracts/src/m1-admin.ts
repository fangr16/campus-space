import { z } from "zod";
import {
  ClockTimeSchema,
  GridCoordinateSchema,
  PowerOutletDtoSchema,
  PowerOutletKindSchema,
} from "./m1";

/*
 * M1 management (TASK-014): rooms and opening hours (REQ-M1-02), the floor plan of seats and
 * outlets (REQ-M1-10) and classroom screens (REQ-M1-05). Served under /api/m1/admin to room
 * managers and administrators only; everyone else gets 403. Rooms and seats are never deleted
 * once used, only retired, so their reservations and violations stay on record.
 */

/** Floor-plan side in grid units; one unit is roughly one desk. */
export const ROOM_SIDE = { min: 4, max: 60 } as const;
/** Upper bounds that keep one layout save inside a short transaction. */
export const MAX_SEATS_PER_ROOM = 300;
export const MAX_OUTLETS_PER_ROOM = 60;
export const MAX_OUTLET_RANGE = 20;
/**
 * Active seats sit at least this many units apart on both axes' larger difference (a desk is
 * 1.4 units wide), and at least one unit inside the walls; outlets may sit on a wall.
 */
export const SEAT_MIN_GAP = 2;

/** Codes as printed on signs: letters, digits and inner hyphens, e.g. "LIB-301", "12", "R1". */
function codeSchema(max: number) {
  return z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[A-Za-z0-9]+(-[A-Za-z0-9]+)*$/, "letters, digits and single inner hyphens only");
}

export const RoomCodeSchema = codeSchema(20);
export const SeatCodeSchema = codeSchema(10);

/** Optimistic-lock token of a room: every change sends the version it was based on. */
export const RoomVersionSchema = z.number().int().positive();

const roomFields = z.object({
  code: RoomCodeSchema,
  name: z.string().trim().min(1).max(40),
  building: z.string().trim().min(1).max(20),
  floor: z.number().int().min(-5).max(60),
  openFrom: ClockTimeSchema,
  openTo: ClockTimeSchema,
  /** null opens the room to the whole campus; a department code restricts it (REQ-M1-02). */
  departmentId: codeSchema(20).nullable(),
  width: z.number().int().min(ROOM_SIDE.min).max(ROOM_SIDE.max),
  height: z.number().int().min(ROOM_SIDE.min).max(ROOM_SIDE.max),
});

const hoursInOrder = {
  check: (room: { openFrom: string; openTo: string }) => room.openFrom < room.openTo,
  params: { message: "openTo must be after openFrom", path: ["openTo"] },
};

/** POST /api/m1/admin/rooms */
export const RoomInputSchema = roomFields.refine(hoursInOrder.check, hoursInOrder.params);
export type RoomInput = z.infer<typeof RoomInputSchema>;

/** PUT /api/m1/admin/rooms/:id */
export const UpdateRoomRequestSchema = roomFields
  .extend({ version: RoomVersionSchema })
  .refine(hoursInOrder.check, hoursInOrder.params);
export type UpdateRoomRequest = z.infer<typeof UpdateRoomRequestSchema>;

/** POST /api/m1/admin/rooms/:id/retire and /restore */
export const RoomVersionRequestSchema = z.object({ version: RoomVersionSchema });
export type RoomVersionRequest = z.infer<typeof RoomVersionRequestSchema>;

/** A room as its managers see it, retired ones included. */
export const AdminRoomSchema = roomFields.extend({
  id: z.string(),
  isActive: z.boolean(),
  /** Active seats only, as students count them. */
  seatCount: z.number().int().nonnegative(),
  outletCount: z.number().int().nonnegative(),
  /** When the current classroom screen link was issued; null when the room has no screen. */
  screenIssuedAt: z.string().datetime().nullable(),
  version: RoomVersionSchema,
});
export type AdminRoom = z.infer<typeof AdminRoomSchema>;

export const AdminSeatSchema = z.object({
  id: z.string(),
  code: z.string(),
  x: GridCoordinateSchema,
  y: GridCoordinateSchema,
  isActive: z.boolean(),
  /** Ever reserved: such a seat can only be retired, never removed from the layout. */
  hasHistory: z.boolean(),
  /** Booked reservations that have not ended, under way included; retiring the seat cancels them. */
  booked: z.number().int().nonnegative(),
});
export type AdminSeat = z.infer<typeof AdminSeatSchema>;

/** GET /api/m1/admin/rooms/:id */
export const AdminRoomDetailSchema = z.object({
  room: AdminRoomSchema,
  seats: z.array(AdminSeatSchema),
  outlets: z.array(PowerOutletDtoSchema),
  /** Booked reservations of the room that have not ended; retiring the room cancels them. */
  booked: z.number().int().nonnegative(),
});
export type AdminRoomDetail = z.infer<typeof AdminRoomDetailSchema>;

/** A seat in a layout save: with `id` an existing seat of the room, without one a new seat. */
export const LayoutSeatSchema = z.object({
  id: z.string().min(1).max(100).optional(),
  code: SeatCodeSchema,
  x: GridCoordinateSchema,
  y: GridCoordinateSchema,
  isActive: z.boolean(),
});
export type LayoutSeat = z.infer<typeof LayoutSeatSchema>;

export const LayoutOutletSchema = z.object({
  id: z.string().min(1).max(100).optional(),
  code: SeatCodeSchema,
  kind: PowerOutletKindSchema,
  x: GridCoordinateSchema,
  y: GridCoordinateSchema,
  range: z.number().int().min(1).max(MAX_OUTLET_RANGE),
});
export type LayoutOutlet = z.infer<typeof LayoutOutletSchema>;

/**
 * PUT /api/m1/admin/rooms/:id/layout: the whole floor plan in one save. Seats left out are
 * removed if never reserved (else refused with SEAT_HAS_HISTORY); outlets left out are removed.
 * Seats switched to inactive are retired, which cancels their bookings that have not started.
 */
export const RoomLayoutRequestSchema = z.object({
  version: RoomVersionSchema,
  seats: z.array(LayoutSeatSchema).max(MAX_SEATS_PER_ROOM),
  outlets: z.array(LayoutOutletSchema).max(MAX_OUTLETS_PER_ROOM),
});
export type RoomLayoutRequest = z.infer<typeof RoomLayoutRequestSchema>;

/**
 * POST /api/m1/admin/rooms/:id/screen: a new classroom screen link (REQ-M1-05). The key in it is
 * shown only in this response and stored hashed; the previous link stops working at once.
 */
export const ScreenLinkSchema = z.object({
  /** Path with the key in its fragment, e.g. /m1/screen/<roomId>#key=…; the origin is the web's. */
  path: z.string(),
  issuedAt: z.string().datetime(),
});
export type ScreenLink = z.infer<typeof ScreenLinkSchema>;

/** What every change returns: the room as it now is and what the change did to bookings. */
export const AdminRoomChangeSchema = z.object({
  detail: AdminRoomDetailSchema,
  /**
   * Reservations this change cancelled: their room or seat was retired, or new opening hours no
   * longer cover them (组长 2026-12-24). Never a no-show; the students are notified.
   */
  cancelled: z.number().int().nonnegative(),
});

/** GET /api/m1/admin/rooms/:id/hours-impact?openFrom=&openTo=, asked before saving new hours. */
export const HoursImpactQuerySchema = z
  .object({ openFrom: ClockTimeSchema, openTo: ClockTimeSchema })
  .refine(hoursInOrder.check, hoursInOrder.params);
export type HoursImpactQuery = z.infer<typeof HoursImpactQuerySchema>;

export const HoursImpactSchema = z.object({
  /** Booked reservations, not ended, that these hours would cancel. */
  cancels: z.number().int().nonnegative(),
});
export type HoursImpact = z.infer<typeof HoursImpactSchema>;
export type AdminRoomChange = z.infer<typeof AdminRoomChangeSchema>;

/**
 * Why a change was refused, in the error's `details` as `{ rule, codes? }`; `codes` names the
 * seats or outlets at fault so the editor can point at them.
 */
export const AdminRule = {
  /** 409: someone changed the room since the given version; reload and redo. */
  STALE: "stale-version",
  /** 409: another room already has this code. */
  ROOM_CODE_TAKEN: "room-code-taken",
  /** 400: a seat or outlet lies outside the floor plan, or the plan shrank under one. */
  OUT_OF_BOUNDS: "out-of-bounds",
  /** 400: two seats, or two outlets, share a code. */
  DUPLICATE_CODE: "duplicate-code",
  /** 400: two active seats closer than SEAT_MIN_GAP. */
  SEATS_TOO_CLOSE: "seats-too-close",
  /** 400: a seat or outlet id that does not belong to this room. */
  UNKNOWN_ITEM: "unknown-item",
  /** 400: a seat left out of the layout was reserved before; retire it instead. */
  SEAT_HAS_HISTORY: "seat-has-history",
} as const;
export type AdminRule = (typeof AdminRule)[keyof typeof AdminRule];

/** What the layout check needs of a seat or an outlet. */
interface PlacedSeat {
  code: string;
  x: number;
  y: number;
  isActive: boolean;
}
interface PlacedOutlet {
  code: string;
  x: number;
  y: number;
}

export interface LayoutProblem {
  rule: AdminRule;
  codes: string[];
}

function duplicates(codes: readonly string[]): string[] {
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const code of codes) (seen.has(code) ? twice : seen).add(code);
  return [...twice];
}

/**
 * Every rule a floor plan breaks, for the server to refuse and the editor to highlight. Empty
 * when the layout may be saved. Retired seats keep their place but may overlap active ones.
 */
export function findLayoutProblems(
  size: { width: number; height: number },
  seats: readonly PlacedSeat[],
  outlets: readonly PlacedOutlet[],
): LayoutProblem[] {
  const problems: LayoutProblem[] = [];
  const add = (rule: AdminRule, codes: string[]) => {
    if (codes.length > 0) problems.push({ rule, codes });
  };
  add(AdminRule.DUPLICATE_CODE, [
    ...duplicates(seats.map((s) => s.code)),
    ...duplicates(outlets.map((o) => o.code)),
  ]);
  add(AdminRule.OUT_OF_BOUNDS, [
    ...seats
      .filter((s) => s.x < 1 || s.y < 1 || s.x > size.width - 1 || s.y > size.height - 1)
      .map((s) => s.code),
    ...outlets.filter((o) => o.x > size.width || o.y > size.height).map((o) => o.code),
  ]);
  const active = seats.filter((s) => s.isActive);
  const close = new Set<string>();
  active.forEach((a, i) => {
    for (const b of active.slice(i + 1)) {
      if (Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) < SEAT_MIN_GAP) {
        close.add(a.code);
        close.add(b.code);
      }
    }
  });
  add(AdminRule.SEATS_TOO_CLOSE, [...close]);
  return problems;
}

/* ----------------------------------------------------------------------------------------- */
/* Voiding no-shows (REQ-M1-06 item 11, 组长 2026-12-24)                                       */
/* ----------------------------------------------------------------------------------------- */

/** The violations page lists at most this many, latest first. */
export const MAX_VIOLATIONS_LISTED = 200;

/** GET /api/m1/admin/violations?roomId=&day=&student= */
export const AdminViolationQuerySchema = z.object({
  roomId: z.string().min(1).max(100).optional(),
  /** Local day (YYYY-MM-DD, M1's zone) the reservation started on. */
  day: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD")
    .optional(),
  /** Part of the student's username or name, as recorded at booking time. */
  student: z.string().trim().min(1).max(40).optional(),
});
export type AdminViolationQuery = z.infer<typeof AdminViolationQuerySchema>;

export const AdminViolationSchema = z.object({
  id: z.string(),
  reservationId: z.string(),
  roomId: z.string(),
  roomName: z.string(),
  seatCode: z.string(),
  from: z.string().datetime(),
  to: z.string().datetime(),
  occurredAt: z.string().datetime(),
  /** Names are null for bookings made before M1 recorded them. */
  student: z.object({
    id: z.string(),
    username: z.string().nullable(),
    displayName: z.string().nullable(),
  }),
  voided: z
    .object({ at: z.string().datetime(), byName: z.string(), reason: z.string() })
    .nullable(),
});
export type AdminViolation = z.infer<typeof AdminViolationSchema>;

/** POST /api/m1/admin/violations/void: voids every listed violation not voided yet. */
export const VoidViolationsRequestSchema = z.object({
  ids: z
    .array(z.string().min(1).max(100))
    .min(1)
    .max(MAX_VIOLATIONS_LISTED)
    .refine((ids) => new Set(ids).size === ids.length, "ids must be unique"),
  reason: z.string().trim().min(2).max(200),
});
export type VoidViolationsRequest = z.infer<typeof VoidViolationsRequestSchema>;

export const VoidViolationsResultSchema = z.object({
  /** How many this call voided; ones voided before are left as they were. */
  voided: z.number().int().nonnegative(),
});
export type VoidViolationsResult = z.infer<typeof VoidViolationsResultSchema>;
