import {
  type AdminRoomDetail,
  findLayoutProblems,
  isCoveredBy,
  type LayoutProblem,
  MAX_OUTLET_RANGE,
  MAX_OUTLETS_PER_ROOM,
  MAX_SEATS_PER_ROOM,
  type PowerOutletKind,
  type RoomLayoutRequest,
  SEAT_MIN_GAP,
} from "@campus/contracts";

/*
 * The floor-plan editor's draft (REQ-M1-10, TASK-014): every change returns a new draft, the
 * page saves it in one go. Rules come from contracts, so the editor flags exactly what the
 * server would refuse.
 */

export interface DraftSeat {
  /** Stable React key: the id for stored seats, a fresh one for new seats. */
  key: string;
  id?: string;
  code: string;
  x: number;
  y: number;
  isActive: boolean;
  hasHistory: boolean;
  /** Booked reservations not ended, under way included; retiring the seat cancels them. */
  booked: number;
}

export interface DraftOutlet {
  key: string;
  id?: string;
  code: string;
  kind: PowerOutletKind;
  x: number;
  y: number;
  range: number;
}

export interface Draft {
  seats: DraftSeat[];
  outlets: DraftOutlet[];
}

export type Selection = { kind: "seat" | "outlet"; key: string } | null;

export interface Size {
  width: number;
  height: number;
}

// Unique across reloads too, since a kept draft may come back with keys from an earlier load.
let created = 0;
const newKey = () => `new-${Date.now().toString(36)}-${++created}`;

export function fromDetail(detail: AdminRoomDetail): Draft {
  return {
    seats: detail.seats.map((s) => ({ ...s, key: s.id })),
    outlets: detail.outlets.map(({ roomId: _, ...o }) => ({ ...o, key: o.id })),
  };
}

export function toLayoutRequest(draft: Draft, version: number): RoomLayoutRequest {
  return {
    version,
    seats: draft.seats.map(({ id, code, x, y, isActive }) => ({ id, code, x, y, isActive })),
    outlets: draft.outlets.map(({ id, code, kind, x, y, range }) => ({
      id,
      code,
      kind,
      x,
      y,
      range,
    })),
  };
}

/** True when saving the draft would change nothing. */
export function sameLayout(a: Draft, b: Draft): boolean {
  return JSON.stringify(toLayoutRequest(a, 1)) === JSON.stringify(toLayoutRequest(b, 1));
}

export function layoutProblems(draft: Draft, size: Size): LayoutProblem[] {
  return findLayoutProblems(size, draft.seats, draft.outlets);
}

/** Codes named by any problem, to outline those items on the plan. */
export function faultyCodes(problems: readonly LayoutProblem[]): Set<string> {
  return new Set(problems.flatMap((p) => p.codes));
}

/** Keys of active seats some outlet reaches, by the server's own rule. */
export function poweredSeats(draft: Draft): Set<string> {
  return new Set(
    draft.seats
      .filter((s) => s.isActive && draft.outlets.some((o) => isCoveredBy(s, o)))
      .map((s) => s.key),
  );
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Seats stay a unit inside the walls; outlets may sit on them. */
export function clampPoint(kind: "seat" | "outlet", x: number, y: number, size: Size) {
  const inset = kind === "seat" ? 1 : 0;
  return {
    x: clamp(Math.round(x), inset, size.width - inset),
    y: clamp(Math.round(y), inset, size.height - inset),
  };
}

export function moveTo(
  draft: Draft,
  selection: Selection,
  x: number,
  y: number,
  size: Size,
): Draft {
  if (!selection) return draft;
  const point = clampPoint(selection.kind, x, y, size);
  return selection.kind === "seat"
    ? {
        ...draft,
        seats: draft.seats.map((s) => (s.key === selection.key ? { ...s, ...point } : s)),
      }
    : {
        ...draft,
        outlets: draft.outlets.map((o) => (o.key === selection.key ? { ...o, ...point } : o)),
      };
}

export function moveBy(draft: Draft, selection: Selection, dx: number, dy: number, size: Size) {
  const item = selected(draft, selection);
  return item && selection ? moveTo(draft, selection, item.x + dx, item.y + dy, size) : draft;
}

export function selected(draft: Draft, selection: Selection): DraftSeat | DraftOutlet | null {
  if (!selection) return null;
  const items: (DraftSeat | DraftOutlet)[] =
    selection.kind === "seat" ? draft.seats : draft.outlets;
  return items.find((item) => item.key === selection.key) ?? null;
}

export function updateSeat(draft: Draft, key: string, patch: Partial<DraftSeat>): Draft {
  return { ...draft, seats: draft.seats.map((s) => (s.key === key ? { ...s, ...patch } : s)) };
}

export function updateOutlet(draft: Draft, key: string, patch: Partial<DraftOutlet>): Draft {
  return { ...draft, outlets: draft.outlets.map((o) => (o.key === key ? { ...o, ...patch } : o)) };
}

/** A seat may leave the plan only if it was never reserved; others must be retired. */
export function canRemoveSeat(seat: DraftSeat): boolean {
  return !seat.hasHistory;
}

export function removeItem(draft: Draft, selection: Selection): Draft {
  if (!selection) return draft;
  if (selection.kind === "outlet") {
    return { ...draft, outlets: draft.outlets.filter((o) => o.key !== selection.key) };
  }
  return {
    ...draft,
    seats: draft.seats.filter((s) => s.key !== selection.key || !canRemoveSeat(s)),
  };
}

/** The smallest two-digit number, as "01", that no seat uses yet. */
function nextSeatCodes(draft: Draft, count: number): string[] {
  const used = new Set(draft.seats.map((s) => s.code));
  const codes: string[] = [];
  for (let n = 1; codes.length < count; n++) {
    const code = String(n).padStart(2, "0");
    if (!used.has(code)) codes.push(code);
  }
  return codes;
}

function nextOutletCode(draft: Draft, kind: PowerOutletKind): string {
  const prefix = kind === "RAIL" ? "R" : "W";
  const used = new Set(draft.outlets.map((o) => o.code));
  let n = 1;
  while (used.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

/** New seats keep clear of every seat, retired ones too, so none is drawn on top of another. */
function clearOf(points: readonly { x: number; y: number }[], x: number, y: number): boolean {
  return points.every((p) => Math.max(Math.abs(p.x - x), Math.abs(p.y - y)) >= SEAT_MIN_GAP);
}

/** First place a new seat fits: two units apart from the top left, then any free point. */
export function freeSpot(draft: Draft, size: Size): { x: number; y: number } | null {
  for (const step of [SEAT_MIN_GAP, 1]) {
    for (let y = SEAT_MIN_GAP; y <= size.height - 1; y += step) {
      for (let x = SEAT_MIN_GAP; x <= size.width - 1; x += step) {
        if (clearOf(draft.seats, x, y)) return { x, y };
      }
    }
  }
  return null;
}

export interface Added {
  draft: Draft;
  selection: Selection;
  /** Places of a block that were left out: off the plan or too close to another seat. */
  skipped: number;
}

/** Adds a block of `rows` × `columns` seats `gap` units apart, its top-left seat at (x, y). */
export function addSeats(
  draft: Draft,
  size: Size,
  block: { rows: number; columns: number; x: number; y: number; gap: number },
): Added {
  const room = MAX_SEATS_PER_ROOM - draft.seats.length;
  const places: { x: number; y: number }[] = [];
  let skipped = 0;
  for (let r = 0; r < block.rows; r++) {
    for (let c = 0; c < block.columns; c++) {
      const x = block.x + c * block.gap;
      const y = block.y + r * block.gap;
      const inside = x >= 1 && y >= 1 && x <= size.width - 1 && y <= size.height - 1;
      if (!inside || !clearOf([...draft.seats, ...places], x, y) || places.length >= room) {
        skipped++;
      } else {
        places.push({ x, y });
      }
    }
  }
  const codes = nextSeatCodes(draft, places.length);
  const seats = places.map((p, i) => ({
    key: newKey(),
    code: codes[i] ?? "",
    ...p,
    isActive: true,
    hasHistory: false,
    booked: 0,
  }));
  const last = seats.at(-1);
  return {
    draft: { ...draft, seats: [...draft.seats, ...seats] },
    selection: last ? { kind: "seat", key: last.key } : null,
    skipped,
  };
}

/** One seat at the first free place, or nothing when the plan is full. */
export function addSeat(draft: Draft, size: Size): Added | null {
  const spot = freeSpot(draft, size);
  if (!spot || draft.seats.length >= MAX_SEATS_PER_ROOM) return null;
  return addSeats(draft, size, { rows: 1, columns: 1, ...spot, gap: SEAT_MIN_GAP });
}

/** A wall socket on the left wall, or a rail in the middle with a wider reach. */
export function addOutlet(draft: Draft, size: Size, kind: PowerOutletKind): Added | null {
  if (draft.outlets.length >= MAX_OUTLETS_PER_ROOM) return null;
  const outlet: DraftOutlet = {
    key: newKey(),
    code: nextOutletCode(draft, kind),
    kind,
    ...(kind === "RAIL"
      ? { x: Math.round(size.width / 2), y: Math.round(size.height / 2), range: 3 }
      : { x: 0, y: Math.round(size.height / 2), range: 1 }),
  };
  return {
    draft: { ...draft, outlets: [...draft.outlets, outlet] },
    selection: { kind: "outlet", key: outlet.key },
    skipped: 0,
  };
}

export const RANGE_LIMIT = MAX_OUTLET_RANGE;

/**
 * What a save would do that a manager must agree to: seats that were in use and are switched
 * off, and how many bookings ahead that cancels.
 */
export function retirements(stored: Draft, draft: Draft): { seats: number; bookings: number } {
  const wasActive = new Map(stored.seats.filter((s) => s.isActive).map((s) => [s.key, s]));
  const retiring = draft.seats.filter((s) => !s.isActive && wasActive.has(s.key));
  return {
    seats: retiring.length,
    bookings: retiring.reduce((sum, s) => sum + (wasActive.get(s.key)?.booked ?? 0), 0),
  };
}

/** Counts shown beside the plan. */
export function tally(draft: Draft): {
  active: number;
  retired: number;
  outlets: number;
  powered: number;
} {
  const active = draft.seats.filter((s) => s.isActive).length;
  return {
    active,
    retired: draft.seats.length - active,
    outlets: draft.outlets.length,
    powered: poweredSeats(draft).size,
  };
}
