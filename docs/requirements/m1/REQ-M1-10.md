---
id: REQ-M1-10
title: 座位平面图：按真实位置显示座位，标出插座和覆盖范围
type: derived
parent: [REQ-M1-09]
origin:
  by: 组长
  date: 2026-10-25
  context: 看完 base repo 的座位列表演示后
status: 已实现
tasks: [TASK-017, TASK-018]
adr: [ADR-0007]
---

# REQ-M1-10 座位平面图：按真实位置显示座位，标出插座和覆盖范围

## 描述

座位不再只是一张列表，而是画在一张平面图上，位置和自习室里的真实相对位置一致。插座的位置和能覆盖到的范围也画出来，覆盖范围内的座位就是"有电"的座位（REQ-M1-09 据此推算）。

## 验收标准

1. 自习室有宽 `width` 和高 `height`，座位有坐标 `x` / `y`，插座有坐标 `x` / `y`、覆盖半径 `range` 和类型 `kind`（固定插座或导轨插座）。
2. 接口返回这间自习室的全部插座。
3. 前端平面图上，被插座覆盖的座位高亮显示，高亮的数量和接口算出的"有电"座位数一致。

## 实现

- `apps/m1-seat/prisma/schema.prisma`、`apps/m1-seat/src/rooms/seat-power.ts`
- `packages/contracts/src/m1.ts`
- 前端 `apps/web/src/features/m1/SeatMap.tsx`

## 验证

- `seat-power.spec.ts`（插座覆盖圈内、边界上、圈外、多个插座）
- `rooms.int-spec.ts`（座位部分）、`seat-map.model.spec.ts`
- 端到端 `e2e/tests/smoke.spec.ts › student logs in, browses rooms and reads the floor plan with power coverage`：页面上高亮的座位数等于接口算出的数量

## 原话

> 2026-10-25 组长：座位设计的不对吧，应该基于一个2d地图把实际的座位位置显示出来。然后插座的位置和可用范围也显示出来。我提的这条算是一个新需求，按照规范处理。

## 变更历史

| 日期 | 改了什么 | 原话或依据 | 提出人 |
|---|---|---|---|
| 2026-10-25 | 提出需求后，AI 给了三种做法，组长选定"插座单独登记，按半径推算哪些座位有电"（ADR-0007），并拆成数据接口（TASK-017）和前端平面图（TASK-018）两次提交 | 当天的对话记录已被自动清理，依据为原 `m1.md` 的细化记录和 ADR-0007 | 组长 |
