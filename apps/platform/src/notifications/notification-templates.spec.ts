import { NotificationTemplate } from "@campus/contracts";
import { describe, expect, it } from "vitest";
import { renderNotification } from "./notification-templates";

describe("renderNotification", () => {
  it("renders the escalation template with a trimmed ticket id", () => {
    expect(
      renderNotification(NotificationTemplate.REPAIR_SLA_ESCALATED, { ticketId: " ticket-1 " }),
    ).toEqual({
      title: "报修工单已超时升级",
      body: "工单 ticket-1 已超过处理期限并升级，请尽快处理。",
    });
  });

  it("renders the rework reminder template", () => {
    expect(
      renderNotification(NotificationTemplate.REPAIR_SLA_REWORK_REMINDER, {
        ticketId: "ticket-2",
      }),
    ).toEqual({
      title: "返工工单已超时",
      body: "工单 ticket-2 的返工处理已超时，请尽快处理。",
    });
  });

  it("does not render missing or unexpected template data", () => {
    expect(renderNotification(NotificationTemplate.REPAIR_SLA_ESCALATED, {})).toBeNull();
    expect(
      renderNotification(NotificationTemplate.REPAIR_SLA_ESCALATED, {
        ticketId: "ticket-1",
        title: "caller supplied",
      }),
    ).toBeNull();
  });

  it("does not render an unknown template key at runtime", () => {
    expect(
      renderNotification("unknown.template" as NotificationTemplate, { ticketId: "ticket-1" }),
    ).toBeNull();
  });
});
