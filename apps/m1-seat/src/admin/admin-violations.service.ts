import type {
  AdminViolation,
  AdminViolationQuery,
  JwtPayload,
  VoidViolationsRequest,
  VoidViolationsResult,
} from "@campus/contracts";
import { Inject, Injectable } from "@nestjs/common";
import { CLOCK, type Clock } from "../clock";
import { localDayRange } from "../reservations/reservation-rules";
import { SettingsService } from "../settings/settings.service";
import { AdminViolationsRepository } from "./admin-violations.repository";

/**
 * Lets room managers and administrators void no-shows (REQ-M1-06 item 11, 组长 2026-12-24), for
 * instance every one in a room on the day its screen was broken. A voided violation stops
 * counting for the student but keeps who voided it, when and why; voiding is not undone.
 */
@Injectable()
export class AdminViolationsService {
  constructor(
    private readonly violations: AdminViolationsRepository,
    private readonly settings: SettingsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(query: AdminViolationQuery): Promise<AdminViolation[]> {
    const started = query.day
      ? localDayRange(query.day, (await this.settings.getReservationSettings()).timezone)
      : undefined;
    return this.violations.list({ roomId: query.roomId, started, student: query.student });
  }

  async void(user: JwtPayload, request: VoidViolationsRequest): Promise<VoidViolationsResult> {
    const voided = await this.violations.void(
      request.ids,
      { id: user.sub, name: user.displayName },
      request.reason,
      this.clock.now(),
    );
    return { voided };
  }
}
