---
id: REQ-M1-07
title: 搜索与历史：按条件找座位，查看历史预约并再次预约
type: original
source: [O-5]
origin:
  by: 任务书
  date: 2026-10-08
status: 已实现
tasks: [TASK-013, TASK-016]
adr: [ADR-0024]
---

# REQ-M1-07 搜索与历史：按条件找座位，查看历史预约并再次预约

## 描述

学生可以方便地搜索需要的座位，也可以查看自己的历史预约，并一键再次预约同一个座位。

## 验收标准

1. 可以按楼宇、关键词搜索自习室。
2. 可以按"靠近插座"筛选座位。
3. 历史预约按时间从新到旧排列。
4. 点"再次预约"时，自动带上原来的座位和时长；开始时间由系统推荐这个座位最近能约的时段（开始不到 15 分钟、还能约的时段也算），学生也可以自己改。同时持有的预约已经到上限时，照常推荐，确认时再说明原因。

## 实现

- `apps/m1-seat/src/rooms/rooms.controller.ts`
- 再约推荐时段：`apps/m1-seat/src/reservations/next-slot.ts`，接口 `GET /api/m1/reservations/next-slot`
- 前端 `apps/web/src/features/m1/RoomsPage.tsx`（关键词和楼宇筛选，放在网址里）、`MyReservationsPage.tsx`（"即将开始"和"历史记录"分组，历史每行"再约"）、`useRebook.ts`（座位页接住再约）

## 验证

- `rooms.int-spec.ts › filters by building and keyword`
- 推荐刚开始的时段（第 4 条）：`next-slot.spec.ts › offers the slot under way while it can still be booked`、`stops offering the slot under way once its 15 minutes are over`
- `my-reservations.model.spec.ts`（含 `rebookLink`）、`rooms.model.spec.ts`（楼宇筛选）、`rebook.model.spec.ts`（再约的提示和网址）
- `next-slot.spec.ts`、`reservations.service.spec.ts › ReservationsService.nextSlot`、`reservations.int-spec.ts › GET /api/m1/reservations/next-slot`
- 端到端 `e2e/tests/reservations.spec.ts › search and history (REQ-M1-07)`：从历史"再约"，座位和时长已选好，时段和服务器推荐的一致；按楼宇筛选，进自习室再返回还在
- 端到端 `e2e/tests/smoke.spec.ts › student logs in, browses rooms and reads the floor plan with power coverage`（浏览自习室列表，并用"靠近插座"筛选座位）

## 原话

> 任务书附件 1 第 5 条（O-5）：搜索与历史查询：为了便于使用，学生需要能够方便地对所需的座位进行搜索，也可以查看历史预定并再次预定该座位。

## 变更历史

| 日期 | 改了什么 | 原话或依据 | 提出人 |
|---|---|---|---|
| 2026-12-22 | 再次预约时，系统先推荐这个座位最近能约的时段，学生也可以自己改（第 4 条） | 组长在"再次预约时，开始时间怎么定？"中回答：都支持吧，反正系统先推荐一个时间段 | 组长 |
| 2026-12-23 | 再约和按楼宇筛选做完，状态改为"已实现"；时长超过现在的上限时按上限推荐（AI 补充，待组长测试时确认） | TASK-013，ADR-0024 | 组长 |
| 2026-12-24 | 推荐时段也包括刚开始、还能约的时段（第 4 条，原来只推荐还没开始的） | 组长在""再约"要不要推荐已经开始的时段？"中选择：也推荐刚开始的 | 组长 |
| 2026-12-24 | 组长确认：到了"同时最多 3 个"时照常推荐，确认时再说明（第 4 条） | 组长在"已经到了"同时最多 3 个"时点再约，怎么提示？"中选择：确认时再提示（现在这样） | 组长 |
