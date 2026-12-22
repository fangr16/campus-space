---
id: REQ-M1-04
title: 预约：整点为单位，一次最多 4 小时且可调
type: original
source: [O-2]
origin:
  by: 任务书
  date: 2026-10-08
status: 已实现
tasks: [TASK-010]
adr: [ADR-0009]
---

# REQ-M1-04 预约：整点为单位，一次最多 4 小时且可调

## 描述

学生查看可用的自习室并预约座位。每次预约以整点小时为单位，一次最多 4 小时，这个上限管理员可以调整。目前只能在开始前取消；开始后的"提前结束"随签到（REQ-M1-05）一起做。

## 验收标准

1. 不是整点、超过时长上限、超出开放时间、时间已过去的预约都被拒绝，并在返回的 `details.rule` 里写明违反了哪条规则。
2. 同一个人在同一时段只能预约一个座位；同一个座位在同一时段只能被预约一次。
3. 多人同时抢同一个座位，恰好一人成功。
4. 预约成功后，在座位状态表 `seat_statuses` 写一行，来源 `source` 为 `M1_RESERVATION`。
5. 管理员可以修改 `maxHours` 等参数，修改后预约规则随之变化。

## 实现

- `apps/m1-seat/src/reservations/`、`apps/m1-seat/src/settings/`
- 数据库迁移 `add_reservations`（用数据库约束保证同一座位时段不重叠）
- 前端 `apps/web/src/features/m1/RoomSeatsPage.tsx`、`SelectionCard.tsx`、`MyReservationsPage.tsx`

## 验证

- `reservation-rules.spec.ts`、`reservations.service.spec.ts`、`reservation.model.spec.ts`
- `reservations.int-spec.ts`，其中 `lets exactly one of ten concurrent requests for the same seat succeed` 验证 10 人同时抢座
- 端到端 `e2e/tests/reservations.spec.ts`：选时段、在平面图上预约、在列表里取消；同一人重叠预约时的提示和从平面图取消

## 原话

> 任务书附件 1 第 2 条（O-2）：预约功能：学生则可以查看可用自习室，并预约自习时间。为了提高座位利用率并考虑减少学生连续学习造成的疲劳，每次预约均以整点小时为单位，最多一次性预约4小时（系统参数可调）。
