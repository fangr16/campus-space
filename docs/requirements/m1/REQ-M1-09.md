---
id: REQ-M1-09
title: 座位特殊标记：靠近插座的座位有标记，可作为搜索条件
type: original
source: [O-7]
origin:
  by: 任务书
  date: 2026-10-08
status: 已实现
tasks: [TASK-017]
adr: [ADR-0007]
---

# REQ-M1-09 座位特殊标记：靠近插座的座位有标记，可作为搜索条件

## 描述

靠近固定插座或移动导轨插座的座位有特殊标记，学生搜索时可以只看这类座位。座位是否"有电"不单独存一个开关，而是根据座位位置是否落在某个插座的覆盖范围内算出来（见 REQ-M1-10）。

## 验收标准

1. 座位是否有电，由它是否在某个插座的覆盖半径内推算得出。
2. 请求 `?hasPower=true` 时，只返回被插座覆盖的座位。
3. 前端有"只看有插座的座位"筛选开关。

## 实现

- `apps/m1-seat/src/rooms/seat-power.ts`
- `apps/m1-seat/src/rooms/rooms.service.ts › listSeats`

## 验证

- `seat-power.spec.ts`
- `rooms.int-spec.ts › returns seats with positions, derived power`
- 破坏实验记录见 `docs/quality/mutation-log.md`

## 原话

> 任务书附件 1 第 7 条（O-7）：座位特殊标记：为了便于学生在线资料获取和学习，靠近固定插座或者移动导轨插座的座位有会有特殊标记，学生也可以在搜索时作为条件，以便学生携带电子设备使用。
