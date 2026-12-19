import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import {
  BookingConflict,
  type BookingsRepository,
  BookingWriteUnavailable,
} from "./bookings.repository";
import { BookingsService } from "./bookings.service";
import type { RoomLookupPort } from "./room-lookup.port";

const body = {
  roomId: "r1",
  purpose: "seminar",
  attendees: 10,
  from: "2026-12-20T09:00:00+08:00",
  to: "2026-12-20T11:00:00+08:00",
};
const room = { id: "r1", isActive: true, seatCount: 10, openFrom: "09:00", openTo: "18:00" };

function setup() {
  const create = vi.fn().mockResolvedValue({ id: "b1", status: "PENDING" });
  const findRoom = vi.fn().mockResolvedValue(room);
  const service = new BookingsService(
    { create } as unknown as BookingsRepository,
    { findRoom } as unknown as RoomLookupPort,
  );
  return { service, create, findRoom };
}

describe("BookingsService", () => {
  it("persists valid requests with a deadline", async () => {
    const { service, create } = setup();
    const now = new Date("2026-12-19T00:00:00Z");
    await expect(service.submit(body, "u1", now)).resolves.toEqual({ id: "b1", status: "PENDING" });
    expect(create).toHaveBeenCalledOnce();
    const [, applicant, levels, deadline] = create.mock.calls[0] ?? [];
    expect(applicant).toBe("u1");
    expect(levels).toBe(Number(process.env.M2_BOOKING_APPROVAL_LEVELS ?? 1));
    expect(deadline.getTime() - now.getTime()).toBe(
      Number(process.env.M2_BOOKING_TTL_HOURS ?? 48) * 3_600_000,
    );
  });

  it("does not persist invalid requests or missing rooms", async () => {
    const { service, create, findRoom } = setup();
    await expect(service.submit({ ...body, attendees: 11 }, "u1")).rejects.toBeInstanceOf(
      BadRequestException,
    );
    findRoom.mockResolvedValue(null);
    await expect(service.submit(body, "u1")).rejects.toBeInstanceOf(NotFoundException);
    expect(create).not.toHaveBeenCalled();
  });

  it("reports overlapping bookings as conflicts", async () => {
    const { service, create } = setup();
    create.mockRejectedValue(new BookingConflict());
    await expect(service.submit(body, "u1")).rejects.toBeInstanceOf(ConflictException);
  });

  it("reports exhausted transaction retries as temporarily unavailable", async () => {
    const { service, create } = setup();
    create.mockRejectedValue(new BookingWriteUnavailable());
    await expect(service.submit(body, "u1")).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
