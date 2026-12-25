---
id: REQ-X-01
title: 维修中的自习室整室座位下架，验收后恢复（M3 → M1）
type: original
source: [O-8]
origin:
  by: 任务书
  date: 2026-10-08
status: 已实现
tasks: [TASK-015, TASK-034]
adr: [ADR-0015, ADR-0019]
---

# REQ-X-01 维修中的自习室整室座位下架，验收后恢复（M3 → M1）

## 描述

某间自习室有一张报修工单进入"维修中"时，这间自习室的全部座位自动不能再预约；工单验收通过后自动恢复。M3 通过网络调用 M1 的接口完成，用的是 `packages/contracts` 里约定的 `RoomBlockRequest` / `RoomReleaseRequest`。

两边都已做完，并在本机把真实的 M1 和 M3 一起跑起来验证过。下架时已有预约怎么处理、和整间借用撞上怎么办，见 REQ-X-06。

## 验收标准

1. 工单进入维修中（`IN_PROGRESS`）后，`GET /api/m1/rooms/:id/seats` 返回的座位都显示为不可用，学生预约被拒绝。
2. 工单验收通过（`ACCEPTED`）后，座位恢复可约。
3. 全程通过网络调用完成；座位占用记录的来源 `source` 是 `M3_REPAIR`，单号 `refId` 是工单号。

## 实现

- M3 一侧：`apps/m3-repair/src/tickets/seat-blocker.ts`
- M1 一侧：`apps/m1-seat/src/seat-status/`（内部接口 `POST /api/m1/seat-status/block` 和 `/release`）

## 验证

- 端到端 `e2e/tests/repair-blocks-seats.spec.ts › a repair in M3 takes every seat of the room offline in M1 until it is accepted`：真实启动各服务，开始维修后整间座位显示维修中，验收后恢复
- `apps/m1-seat/src/seat-status/seat-status.int-spec.ts › takes every seat of the room offline, recording who did it (X-1, X-3)`
- `apps/m3-repair/src/tickets/tickets.int-spec.ts`（M3 一侧何时下架、何时恢复）

## 原话

> 任务书 二、跨模块集成（O-8）：M3 → M1：某自习室存在"维修中"的报修工单时，该室全部座位自动从可预约列表下架；工单验收通过后自动恢复。

## 变更历史

| 日期 | 改了什么 | 原话或依据 | 提出人 |
|---|---|---|---|
| 2026-12-22 | M1 一侧接口完成（TASK-015），状态改为"已实现" | 本机端到端测试通过；决策见 ADR-0019 | 组长 |
