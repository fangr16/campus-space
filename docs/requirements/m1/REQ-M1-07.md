---
id: REQ-M1-07
title: 搜索与历史：按条件找座位，查看历史预约并再次预约
type: original
source: [O-5]
origin:
  by: 任务书
  date: 2026-10-08
status: 降级实现
note: 按楼宇和关键词搜索自习室、按插座筛选座位、历史预约列表已做；"再次预约"还没做，见 TASK-013
tasks: [TASK-013, TASK-016]
---

# REQ-M1-07 搜索与历史：按条件找座位，查看历史预约并再次预约

## 描述

学生可以方便地搜索需要的座位，也可以查看自己的历史预约，并一键再次预约同一个座位。

## 验收标准

1. 可以按楼宇、关键词搜索自习室。
2. 可以按"靠近插座"筛选座位。
3. 历史预约按时间从新到旧排列。
4. 点"再次预约"时，自动带上原来的座位和时长。

## 实现

- `apps/m1-seat/src/rooms/rooms.controller.ts`
- 前端 `apps/web/src/features/m1/RoomsPage.tsx`、`MyReservationsPage.tsx`（"即将开始"和"历史记录"分组）

## 验证

- `rooms.int-spec.ts › filters by building and keyword`
- `my-reservations.model.spec.ts`
- 端到端 `e2e/tests/smoke.spec.ts › student logs in, browses rooms and reads the floor plan with power coverage`（浏览自习室列表，并用"靠近插座"筛选座位）

## 原话

> 任务书附件 1 第 5 条（O-5）：搜索与历史查询：为了便于使用，学生需要能够方便地对所需的座位进行搜索，也可以查看历史预定并再次预定该座位。
