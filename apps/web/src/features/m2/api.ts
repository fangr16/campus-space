import { z } from "zod";
import { api } from "../../lib/app-context";

/** M2 returns serialized Prisma RoomBooking rows. Keep this view local to web. */
export const BookingSchema = z.object({
  id: z.string().min(1),
  roomId: z.string().min(1),
  purpose: z.string(),
  attendees: z.number().int().positive(),
  from: z.string().datetime({ offset: true }),
  to: z.string().datetime({ offset: true }),
  status: z.enum(["PENDING", "APPROVED", "REJECTED", "CANCELLED", "EXPIRED"]),
  currentLevel: z.number().int().positive(),
  requiredLevels: z.number().int().positive(),
  expiresAt: z.string().datetime({ offset: true }),
  createdAt: z.string().datetime({ offset: true }),
});

export type Booking = z.infer<typeof BookingSchema>;
export type BookingInput = Pick<Booking, "roomId" | "from" | "to" | "purpose" | "attendees">;
export type DecisionInput = { decision: "APPROVED" | "REJECTED"; comment?: string };

const BookingListSchema = z.array(BookingSchema);
export const fetchMine = () => api.get("/api/m2/bookings/mine", BookingListSchema);
export const fetchPending = () => api.get("/api/m2/bookings/pending-approvals", BookingListSchema);
export const submitBooking = (input: BookingInput) =>
  api.post("/api/m2/bookings", BookingSchema, input);
export const cancelBooking = (id: string) =>
  api.post(`/api/m2/bookings/${encodeURIComponent(id)}/cancel`, BookingSchema, {});
export const decideBooking = (id: string, input: DecisionInput) =>
  api.post(`/api/m2/bookings/${encodeURIComponent(id)}/decisions`, BookingSchema, input);
