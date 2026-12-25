# apps/m1-seat

M1 study-seat reservation and the room/seat master data (D-2). Prefix `api/m1`, schema
`m1`, port 3011. Owner: module group 1. It is the reference slice:
migration → seed → repository → service → controller → unit + integration tests.

## Owns

- `rooms/` room and seat master data, search, visibility and the floor plan (REQ-M1-02,
  07, 09, 10). `seat-power.ts` derives power from outlets; never store it.
  `seat-availability.ts` computes per-seat state for a `from`/`to` window (REQ-M1-11,
  ADR-0010): MINE > BLOCKED > RESERVED at `from`, else FREE with `freeUntil`.
- `reservations/` booking and cancellation (REQ-M1-04); rules are pure functions in
  `reservation-rules.ts`, the clock is injected (`CLOCK`). `settings/` holds module parameters.
- `seat-status/` internal block/release for M3 and M2 (X-1, X-2, X-6, ADR-0019): BLOCKED rows
  are derived from `room_blocks` by `room-blocks.ts` under the room's row lock.
- `check-in/` check-in and the classroom screen (REQ-M1-05, ADR-0021).
- `reminders/` reminders, no-shows and violations (REQ-M1-06, ADR-0022), scanned every minute.
- `admin/` management (ADR-0025): retire, never delete; lock the room, check `version`.
- `stats/` read-only statistics (ADR-0027): grouped counts only, never a student.

## Tables

`rooms`, `seats`, `power_outlets`, `seat_statuses`, `reservations`, `settings`, `room_blocks`,
`room_screens`, `reservation_notices`, `violations`, `scan_heartbeats`. Overlapping seat statuses are rejected by a database exclusion constraint (ADR-0009); never bypass it. `seats.hasPowerOutlet` is deprecated
(derived at read time) and is dropped in the release after ADR-0007. `seat_statuses.source` mirrors
`SeatStatusSource` in contracts (X-3). Never write a status row without `source` and `refId`.

## Conventions

- Rooms a caller may not see are 404, not 403, so department-only rooms do not leak.
- Pure rules (visibility, opening hours) live in `room-visibility.ts` and are unit tested;
  controllers and repositories are covered by `rooms.int-spec.ts` against `m1_test`.
- Opening hours are "HH:mm" strings validated by `ClockTimeSchema`; store times in UTC.
- Prisma client lives in `generated/prisma`; run `pnpm generate` after schema edits.
