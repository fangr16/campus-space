import { RepairTicketDtoSchema } from "@campus/contracts";
import { z } from "zod";
import { api } from "../../lib/app-context";

/*
 * The workbench reads M2 and M3 only through their existing public endpoints (TASK-085); the
 * M1, platform and notification calls are the ones their own pages use.
 */

/** The two M2 fields the cards count; the rest of a booking is left unread. */
const BookingListSchema = z.array(
  z.object({ status: z.string(), expiresAt: z.string().nullable().optional() }),
);
const TicketListSchema = z.array(RepairTicketDtoSchema);

/** Pending bookings this approver may decide (M2, REQ-M2-03). */
export function fetchPendingApprovals() {
  return api.get("/api/m2/bookings/pending-approvals", BookingListSchema);
}

/** The applicant's own bookings (M2, REQ-M2-05). */
export function fetchMyBookings() {
  return api.get("/api/m2/bookings/mine", BookingListSchema);
}

/** Tickets the caller reported or was given; every ticket for an administrator (M3). */
export function fetchMyTickets() {
  return api.get("/api/m3/tickets", TicketListSchema);
}
