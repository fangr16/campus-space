---
id: REQ-X-01
title: 维修中的自习室整室座位下架，验收后恢复（M3 → M1）
type: original
source: [O-8]
origin:
  by: 任务书
  date: 2026-10-08
status: 进行中
tasks: [TASK-015, TASK-034]
adr: [ADR-0015]
---

# REQ-X-01 维修中的自习室整室座位下架，验收后恢复（M3 → M1）

## 描述

某间自习室有一张报修工单进入"维修中"时，这间自习室的全部座位自动不能再预约；工单验收通过后自动恢复。M3 通过网络调用 M1 的接口完成，用的是 `packages/contracts` 里约定的 `RoomBlockRequest` / `RoomReleaseRequest`。

M3 这一侧已经做完，并用模拟的 M1 测试过；M1 这一侧的接口（TASK-015）还没做，所以两边还没有真正连起来。

## 验收标准

1. 工单进入维修中（`IN_PROGRESS`）后，`GET /api/m1/rooms/:id/seats` 返回的座位都显示为不可用，学生预约被拒绝。
2. 工单验收通过（`ACCEPTED`）后，座位恢复可约。
3. 全程通过网络调用完成；座位占用记录的来源 `source` 是 `M3_REPAIR`，单号 `refId` 是工单号。

## 实现

- M3 一侧：`apps/m3-repair/src/tickets/seat-blocker.ts`
- M1 一侧：待 TASK-015

## 原话

> 任务书 二、跨模块集成（O-8）：M3 → M1：某自习室存在"维修中"的报修工单时，该室全部座位自动从可预约列表下架；工单验收通过后自动恢复。
