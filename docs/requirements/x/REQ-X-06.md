---
id: REQ-X-06
title: 下架时如何处理已有的预约，以及维修和整间借用撞在一起时怎么办
type: derived
parent: [REQ-X-01, REQ-X-02]
origin:
  by: 组长
  date: 2026-12-22
  context: 确定座位下架接口（TASK-015）的方案时
status: 已实现
tasks: [TASK-015, TASK-012]
adr: [ADR-0019, ADR-0022]
---

# REQ-X-06 下架时如何处理已有的预约，以及维修和整间借用撞在一起时怎么办

## 描述

REQ-X-01 和 REQ-X-02 只说了"下架"和"恢复"，没说两件事：下架的时段里已经有学生约了座怎么办；维修和整间借用撞在同一间、同一段时间怎么办。这条需求把组长的决定写下来。

## 验收标准

1. 下架时段里已经约好的座位，预约自动取消，不算违约；取消原因写明是"自习室维修"还是"整间教室被借用"。
2. 学生在"我的预约"的历史记录里能看到取消原因。
3. 维修随时可以开始，即使这间自习室之后已经批了整间借用；已批的借用照样记着，维修结束后它的时段照常占用。
4. 维修和借用重叠的时段，座位显示"维修中"。
5. 自习室正在维修时，M2 再要求占座一律被拒绝，原因是 `room-under-repair`，不管借的是哪天。
6. 预约被取消时，学生在消息中心收到通知，写明是维修还是整间借用。

## 实现

- `apps/m1-seat/src/seat-status/`：`room-blocks.ts`（哪段时间归谁、什么时候拒绝）、`seat-status.service.ts`、`seat-status.repository.ts`
- 数据库迁移 `20261222090000_add_room_blocks`
- `packages/contracts/src/m1.ts`（`ReservationCancelReason`）、`packages/contracts/src/events.ts`（`SeatBlockRule`）
- 前端 `apps/web/src/features/m1/my-reservations.model.ts › historyStatus`、`MyReservationsPage.tsx`
- 取消时的通知：`seat-status.repository.ts › cancelReservationsIn` 在同一个事务里排消息，由 `apps/m1-seat/src/reminders/` 的检查发出（ADR-0022）

## 验证

- `room-blocks.spec.ts`、`seat-status.service.spec.ts`
- `seat-status.int-spec.ts › cancels reservations inside the blocked time, says why, and leaves the rest alone`
- `seat-status.int-spec.ts › refuses a new whole-room booking while the room is under repair, for any date`
- `seat-status.int-spec.ts › lets a repair start over an approved booking and hands the time back when it ends`
- `my-reservations.model.spec.ts › historyStatus`
- `reminders.int-spec.ts › queues a notice for each cancelled reservation, naming the repair, without a violation`

## 原话

> 2026-12-22 组长在"M2 或 M3 下架整间自习室时，如果那个时段已经有学生预约了，M1 怎么处理？"中选择：取消预约并通知学生。
>
> 2026-12-22 组长：维修和整间借用共存，什么情况下会出现这种事？照常理来讲可以共存吗，比如我接用一间正在维修中的自习室
>
> 2026-12-22 组长在"维修和整间借用撞上时，用哪个规则？"中选择：维修优先，在修时不批新借用。
>
> 2026-12-22 组长在"学生的预约被取消时，什么时候给他发消息？"中选择：和提醒功能一起做。

## 变更历史

| 日期 | 改了什么 | 原话或依据 | 提出人 |
|---|---|---|---|
| 2026-12-22 | AI 最初建议"维修和借用两个都生效，在修期间也照常批借用"；组长追问后改为"在修期间不批新借用" | "照常理来讲可以共存吗，比如我接用一间正在维修中的自习室" | 组长 |
| 2026-12-22 | 取消预约时发消息通知学生（第 6 条）完成，状态改为已实现 | 按组长决定和提醒功能（TASK-012）一起做 | 组长 |
