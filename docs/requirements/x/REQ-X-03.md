---
id: REQ-X-03
title: 每条座位占用记录都写明来源
type: original
source: [O-10]
origin:
  by: 任务书
  date: 2026-10-08
status: 已实现
tasks: [TASK-010, TASK-015]
---

# REQ-X-03 每条座位占用记录都写明来源

## 描述

M1 记录的每一条座位占用都要写明是谁造成的：M1 个人预约、M2 整教室预约审批，还是 M3 报修，方便追查和验收。

## 验收标准

1. 座位状态表 `seat_statuses` 每一行都有来源 `source`（只能是 `M1_RESERVATION`、`M2_ROOM_BOOKING`、`M3_REPAIR` 之一）和单号 `refId`。
2. 按座位和时间段能查到占用它的来源。

## 实现

- `packages/contracts/src/seat-status.ts`（`SeatStatusSource`）
- `apps/m1-seat/prisma/schema.prisma`（`source` 和 `refId` 为必填）
- `apps/m1-seat/src/rooms/seat-availability.ts`（按时间段查询时返回来源）

## 验证

- `reservations.int-spec.ts › creates a reservation and its RESERVED seat status with M1 provenance (X-3)`
- `seat-availability.spec.ts`、`rooms.int-spec.ts › availability in a window`（返回的座位状态带来源）
- `seat-status.int-spec.ts › takes every seat of the room offline, recording who did it (X-1, X-3)`（维修下架的每一行都写明 `M3_REPAIR` 和工单号）

## 原话

> 任务书 二、跨模块集成（O-10）：M1 的座位状态必须记录写入来源（M1 自身预约／M2 审批占用／M3 报修下架），供追溯与验收。
