import {
  AdminRule,
  findLayoutProblems,
  type LayoutOutlet,
  type LayoutProblem,
  type LayoutSeat,
  type PowerOutletKind,
} from "@campus/contracts";

/** A seat as stored, with whether it was ever reserved. */
export interface StoredSeat {
  id: string;
  code: string;
  x: number;
  y: number;
  isActive: boolean;
  hasHistory: boolean;
}

export interface StoredOutlet {
  id: string;
  code: string;
  kind: PowerOutletKind;
  x: number;
  y: number;
  range: number;
}

/** An existing seat or outlet whose saved fields change; `renamed` when its code does. */
export type Changed<T> = Omit<T, "id"> & { id: string; renamed: boolean };

/** The writes that turn the stored floor plan into the wanted one. */
export interface LayoutPlan {
  createSeats: Omit<LayoutSeat, "id">[];
  updateSeats: Changed<LayoutSeat>[];
  deleteSeatIds: string[];
  /** Active seats switched off: their bookings that have not started get cancelled. */
  retireSeatIds: string[];
  createOutlets: Omit<LayoutOutlet, "id">[];
  updateOutlets: Changed<LayoutOutlet>[];
  deleteOutletIds: string[];
}

export type LayoutOutcome = { ok: true; plan: LayoutPlan } | { ok: false; problem: LayoutProblem };

/** Ids that are not the room's, or that appear twice, named by the code they came with. */
function strangers(items: readonly { id?: string; code: string }[], known: ReadonlySet<string>) {
  const seen = new Set<string>();
  const codes: string[] = [];
  for (const item of items) {
    if (item.id === undefined) continue;
    if (!known.has(item.id) || seen.has(item.id)) codes.push(item.code);
    seen.add(item.id);
  }
  return codes;
}

function diff<S extends { id: string; code: string }, W extends { id?: string; code: string }>(
  stored: readonly S[],
  wanted: readonly W[],
  same: (before: S, after: Omit<W, "id">) => boolean,
) {
  const byId = new Map(stored.map((s) => [s.id, s]));
  const kept = new Set(wanted.flatMap((w) => (w.id ? [w.id] : [])));
  const updates: (Omit<W, "id"> & { id: string; renamed: boolean })[] = [];
  const creates: Omit<W, "id">[] = [];
  for (const { id, ...fields } of wanted) {
    const before = id ? byId.get(id) : undefined;
    if (!before || !id) {
      creates.push(fields);
    } else if (!same(before, fields)) {
      updates.push({ ...fields, id, renamed: before.code !== fields.code });
    }
  }
  return { creates, updates, removed: stored.filter((s) => !kept.has(s.id)) };
}

/**
 * Plans one floor-plan save (REQ-M1-10, TASK-014): checks the wanted plan against the room's size
 * and the rules shared with the editor, then lists the writes. A seat may only leave the plan if
 * it was never reserved; otherwise it has to be retired, so its history stays.
 */
export function planLayout(
  size: { width: number; height: number },
  stored: { seats: readonly StoredSeat[]; outlets: readonly StoredOutlet[] },
  wanted: { seats: readonly LayoutSeat[]; outlets: readonly LayoutOutlet[] },
): LayoutOutcome {
  const unknown = [
    ...strangers(wanted.seats, new Set(stored.seats.map((s) => s.id))),
    ...strangers(wanted.outlets, new Set(stored.outlets.map((o) => o.id))),
  ];
  if (unknown.length > 0) {
    return { ok: false, problem: { rule: AdminRule.UNKNOWN_ITEM, codes: unknown } };
  }
  const [problem] = findLayoutProblems(size, wanted.seats, wanted.outlets);
  if (problem) return { ok: false, problem };

  const seats = diff(
    stored.seats,
    wanted.seats,
    (a, b) => a.code === b.code && a.x === b.x && a.y === b.y && a.isActive === b.isActive,
  );
  const used = seats.removed.filter((s) => s.hasHistory).map((s) => s.code);
  if (used.length > 0) {
    return { ok: false, problem: { rule: AdminRule.SEAT_HAS_HISTORY, codes: used } };
  }
  const outlets = diff(
    stored.outlets,
    wanted.outlets,
    (a, b) =>
      a.code === b.code && a.kind === b.kind && a.x === b.x && a.y === b.y && a.range === b.range,
  );
  const wasActive = new Set(stored.seats.filter((s) => s.isActive).map((s) => s.id));
  return {
    ok: true,
    plan: {
      createSeats: seats.creates,
      updateSeats: seats.updates,
      deleteSeatIds: seats.removed.map((s) => s.id),
      retireSeatIds: seats.updates
        .filter((s) => !s.isActive && wasActive.has(s.id))
        .map((s) => s.id),
      createOutlets: outlets.creates,
      updateOutlets: outlets.updates,
      deleteOutletIds: outlets.removed.map((o) => o.id),
    },
  };
}
