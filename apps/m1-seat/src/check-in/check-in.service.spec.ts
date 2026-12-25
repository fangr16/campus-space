import { type JwtPayload, Role } from "@campus/contracts";
import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { beforeEach, describe, expect, it } from "vitest";
import type {
  CheckInRepository,
  CheckInTarget,
  ScreenRecord,
  ScreenView,
} from "./check-in.repository";
import { CheckInService } from "./check-in.service";
import { codeAt, hashScreenKey, stepOf } from "./check-in-code";

const NOW = new Date("2026-12-23T02:05:00.000Z");
const SECRET = "secret-0123456789abcdef";
const student: JwtPayload = {
  sub: "alice",
  username: "alice",
  displayName: "Alice",
  roles: [Role.STUDENT],
  departmentId: null,
};

/** In-memory stand-in; the real repository is covered by check-in.int-spec.ts. */
class FakeRepository {
  reservation: CheckInTarget | null = {
    id: "r1",
    userId: "alice",
    roomId: "room-1",
    status: "BOOKED",
    from: new Date("2026-12-23T02:00:00.000Z"),
    createdAt: new Date("2026-12-22T12:00:00.000Z"),
    checkedInAt: null,
    checkInLockedUntil: null,
  };
  screenRecord: ScreenRecord | null = {
    roomId: "room-1",
    keyHash: hashScreenKey("screen-key"),
    secret: SECRET,
  };
  failures = 0;
  checkedInAt: Date | null = null;

  async findReservation() {
    return this.reservation;
  }
  async findScreen() {
    return this.screenRecord;
  }
  stillBooked = true;
  lockedUntil: Date | null = null;

  async markCheckedIn(id: string, at: Date) {
    if (!this.stillBooked) return null;
    this.checkedInAt = at;
    this.failures = 0;
    return { id, checkedInAt: at.toISOString() };
  }
  async reserveAttempt(_id: string, at: Date) {
    if (this.lockedUntil && this.lockedUntil > at) return null;
    this.failures += 1;
    if (this.failures < 5) return { lockedUntil: null };
    this.failures = 0;
    this.lockedUntil = new Date(at.getTime() + 600_000);
    return { lockedUntil: this.lockedUntil };
  }
  async screenView(): Promise<ScreenView | null> {
    return { roomCode: "LIB-301", roomName: "图书馆三楼自习室", seatCount: 40, freeNow: 31 };
  }
}

let repository: FakeRepository;
let service: CheckInService;

beforeEach(() => {
  repository = new FakeRepository();
  service = new CheckInService(repository as unknown as CheckInRepository, { now: () => NOW });
});

const currentCode = () => codeAt(SECRET, "room-1", stepOf(NOW));
const detailsOf = async (promise: Promise<unknown>) => {
  const error = await promise.catch((e: unknown) => e);
  return (error as { getResponse: () => Record<string, unknown> }).getResponse();
};

describe("CheckInService.checkIn", () => {
  it("records the check-in for the code on screen", async () => {
    const result = await service.checkIn(student, "r1", currentCode());

    expect(result).toMatchObject({ checkedInAt: NOW.toISOString() });
    expect(repository.failures).toBe(0);
  });

  it("refuses an unknown reservation and someone else's alike, as not found", async () => {
    await expect(
      service.checkIn({ ...student, sub: "bob" }, "r1", currentCode()),
    ).rejects.toBeInstanceOf(NotFoundException);
    repository.reservation = null;
    await expect(service.checkIn(student, "r1", currentCode())).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it.each([
    ["a cancelled reservation", { status: "CANCELLED" as const }, "not-booked"],
    ["a second check-in", { checkedInAt: NOW }, "already-checked-in"],
    ["too early", { from: new Date("2026-12-23T03:00:00.000Z") }, "check-in-not-open"],
    ["too late", { from: new Date("2026-12-23T01:00:00.000Z") }, "check-in-closed"],
  ])("refuses %s with a conflict naming the rule", async (_name, change, rule) => {
    repository.reservation = { ...(repository.reservation as CheckInTarget), ...change };

    await expect(service.checkIn(student, "r1", currentCode())).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect((await detailsOf(service.checkIn(student, "r1", currentCode()))).rule).toBe(rule);
    expect(repository.checkedInAt).toBeNull();
  });

  it("refuses while locked and says until when", async () => {
    const until = new Date(NOW.getTime() + 60_000);
    repository.reservation = {
      ...(repository.reservation as CheckInTarget),
      checkInLockedUntil: until,
    };

    expect(await detailsOf(service.checkIn(student, "r1", currentCode()))).toMatchObject({
      rule: "check-in-locked",
      lockedUntil: until.toISOString(),
    });
  });

  it("accepts again once the lock has passed", async () => {
    const past = new Date(NOW.getTime() - 1);
    repository.reservation = {
      ...(repository.reservation as CheckInTarget),
      checkInLockedUntil: past,
    };

    await expect(service.checkIn(student, "r1", currentCode())).resolves.toBeDefined();
  });

  it("refuses a room without a screen", async () => {
    repository.screenRecord = null;

    expect((await detailsOf(service.checkIn(student, "r1", currentCode()))).rule).toBe(
      "check-in-unavailable",
    );
  });

  it("refuses a burst that finds the lock already taken, saying until when", async () => {
    // A parallel request set the lock after this one read the reservation.
    repository.lockedUntil = new Date(NOW.getTime() + 60_000);
    const first = repository.reservation as CheckInTarget;
    let reads = 0;
    repository.findReservation = async () =>
      reads++ === 0 ? first : { ...first, checkInLockedUntil: repository.lockedUntil };

    expect(await detailsOf(service.checkIn(student, "r1", currentCode()))).toMatchObject({
      rule: "check-in-locked",
      lockedUntil: (repository.lockedUntil as Date).toISOString(),
    });
  });

  it("does not check in a reservation cancelled between reading and writing", async () => {
    repository.stillBooked = false;

    expect((await detailsOf(service.checkIn(student, "r1", currentCode()))).rule).toBe(
      "not-booked",
    );
  });

  it("tells a wrong code from an expired one and counts both as failures", async () => {
    const expired = codeAt(SECRET, "room-1", stepOf(NOW) - 3);
    const wrong = currentCode() === "000000" ? "000001" : "000000";

    await expect(service.checkIn(student, "r1", wrong)).rejects.toBeInstanceOf(BadRequestException);
    expect((await detailsOf(service.checkIn(student, "r1", expired))).rule).toBe("code-expired");
    expect((await detailsOf(service.checkIn(student, "r1", wrong))).rule).toBe("wrong-code");
    expect(repository.failures).toBe(3);
  });

  it("reports when the fifth wrong code locks check-in", async () => {
    const wrong = currentCode() === "000000" ? "000001" : "000000";
    for (let i = 0; i < 4; i++) await service.checkIn(student, "r1", wrong).catch(() => undefined);

    expect(await detailsOf(service.checkIn(student, "r1", wrong))).toMatchObject({
      rule: "wrong-code",
      lockedUntil: new Date(NOW.getTime() + 600_000).toISOString(),
    });
  });
});

describe("CheckInService.screen", () => {
  it("shows the current code and when it changes, given the right key", async () => {
    expect(await service.screen("room-1", "screen-key")).toEqual({
      roomId: "room-1",
      roomCode: "LIB-301",
      roomName: "图书馆三楼自习室",
      code: currentCode(),
      validUntil: "2026-12-23T02:10:00.000Z",
      seatCount: 40,
      freeNow: 31,
    });
  });

  it.each([
    ["a wrong key", "other-key"],
    ["no key", undefined],
  ])("answers 404 for %s, the same as for a room without a screen", async (_name, key) => {
    await expect(service.screen("room-1", key)).rejects.toBeInstanceOf(NotFoundException);
  });

  it("answers 404 when the room has no screen or no longer exists", async () => {
    repository.screenView = async () => null;
    await expect(service.screen("room-1", "screen-key")).rejects.toBeInstanceOf(NotFoundException);
    repository.screenRecord = null;
    await expect(service.screen("room-1", "screen-key")).rejects.toBeInstanceOf(NotFoundException);
  });
});
