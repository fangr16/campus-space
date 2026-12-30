import { CurrentUser, RequirePermission } from "@campus/auth";
import {
  type AcceptTicketRequest,
  AcceptTicketRequestSchema,
  type DispatchTicketRequest,
  DispatchTicketRequestSchema,
  type JwtPayload,
  Permission,
  type RejectTicketRequest,
  RejectTicketRequestSchema,
  type RepairTicketDto,
  type ReportTicketRequest,
  ReportTicketRequestSchema,
  type TicketEventDto,
} from "@campus/contracts";
import { ZodValidationPipe } from "@campus/nest-common";
import { Body, Controller, Get, Param, Post } from "@nestjs/common";
import { TicketsService } from "./tickets.service";

/**
 * Repair tickets. Reporting, dispatching and repairing each need their permission, reported by
 * platform on every call (REQ-X-07); accepting or rejecting a repair is the reporter's own act.
 */
@Controller("tickets")
export class TicketsController {
  constructor(private readonly tickets: TicketsService) {}

  @RequirePermission(Permission.M3_TICKET_REPORT)
  @Post()
  report(
    @CurrentUser() user: JwtPayload,
    @Body(new ZodValidationPipe(ReportTicketRequestSchema)) body: ReportTicketRequest,
  ): Promise<RepairTicketDto> {
    return this.tickets.report(user, body);
  }

  @RequirePermission(Permission.M3_TICKET_DISPATCH)
  @Post(":id/dispatch")
  dispatch(
    @CurrentUser() user: JwtPayload,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(DispatchTicketRequestSchema)) body: DispatchTicketRequest,
  ): Promise<RepairTicketDto> {
    return this.tickets.dispatch(user, id, body);
  }

  @RequirePermission(Permission.M3_TICKET_WORK)
  @Post(":id/start")
  start(@CurrentUser() user: JwtPayload, @Param("id") id: string): Promise<RepairTicketDto> {
    return this.tickets.transition(user, id, "IN_PROGRESS");
  }

  @RequirePermission(Permission.M3_TICKET_WORK)
  @Post(":id/complete")
  complete(@CurrentUser() user: JwtPayload, @Param("id") id: string): Promise<RepairTicketDto> {
    return this.tickets.transition(user, id, "DONE");
  }

  @Get()
  list(@CurrentUser() user: JwtPayload): Promise<RepairTicketDto[]> {
    return this.tickets.list(user);
  }

  @Post(":id/accept")
  accept(
    @CurrentUser() user: JwtPayload,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(AcceptTicketRequestSchema)) body: AcceptTicketRequest,
  ): Promise<RepairTicketDto> {
    return this.tickets.accept(user, id, body);
  }

  @Post(":id/reject")
  reject(
    @CurrentUser() user: JwtPayload,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(RejectTicketRequestSchema)) body: RejectTicketRequest,
  ): Promise<RepairTicketDto> {
    return this.tickets.reject(user, id, body);
  }

  @Get(":id/events")
  events(@CurrentUser() user: JwtPayload, @Param("id") id: string): Promise<TicketEventDto[]> {
    return this.tickets.events(user, id);
  }
}
