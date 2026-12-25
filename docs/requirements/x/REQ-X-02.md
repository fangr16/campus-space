---
id: REQ-X-02
title: 整教室预约审批通过后，该时段整室座位被占用（M2 → M1）
type: original
source: [O-9]
origin:
  by: 任务书
  date: 2026-10-08
status: 已实现
tasks: [TASK-015, TASK-024]
adr: [ADR-0019]
---

# REQ-X-02 整教室预约审批通过后，该时段整室座位被占用（M2 → M1）

## 描述

整间教室的预约审批通过后，这间自习室在预约时段内的全部座位都被占用，学生不能个人预约；审批被驳回或超时撤销后恢复。M2 通过网络调用 M1 的接口完成。

## 验收标准

1. 审批通过后，这个时段内的个人预约被拒绝。
2. 申请被驳回（`REJECTED`）、超时（`EXPIRED`）或撤销（`CANCELLED`）后，这个时段可以重新个人预约。
3. 座位占用记录的来源 `source` 是 `M2_ROOM_BOOKING`，单号 `refId` 是预约申请号。

## 实现

- M1：`apps/m1-seat/src/seat-status/`（`POST /api/m1/seat-status/block`、`/release`，来源 `M2_ROOM_BOOKING`）
- M2：`apps/m2-room/src/bookings/seat-blocker.ts`、`http-seat-blocker.ts`（最后一级审批通过时占用，撤销已通过的申请时释放；驳回、超时的申请从未占用）

## 验证

- M1：`seat-status.int-spec.ts`
- M2：`seat-blocker.spec.ts`、`http-seat-blocker.spec.ts`、`decision-record.int-spec.ts`
- 两边一起：端到端 `e2e/tests/room-booking-blocks-seats.spec.ts`，2026-12-24 在合并了最新 main（含 M2 的 TASK-024）和 PR #17 的分支上通过

## 原话

> 任务书 二、跨模块集成（O-9）：M2 → M1：整教室预约审批通过后，该室在预约时段内的全部座位被占用，不接受个人预约；审批驳回或超时撤销后回滚。

## 变更历史

| 日期 | 改了什么 | 原话或依据 | 提出人 |
|---|---|---|---|
| 2026-12-22 | M1 一侧接口完成（TASK-015），状态改为"进行中"；还差 M2 调用（TASK-024）。教室在修时 M1 会拒绝占座，M2 接入时要处理 | ADR-0019、REQ-X-06 | 组长 |
| 2026-12-24 | M2 调用完成（TASK-024，PR #16），合起来跑端到端测试通过，状态改为"已实现"，从未完成清单拿掉 | 组长在"未完成清单里 REQ-X-02 两行重复，留哪行？"中选择：留这一期的，测通过就划掉（推荐） | 组长 |
