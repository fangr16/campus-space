---
id: REQ-M1-02
title: 自习室与开放时间；院系自习室只对本院系开放
type: original
source: [O-1.1, O-0.1]
origin:
  by: 任务书
  date: 2026-10-08
status: 降级实现
note: 学生能看到的自习室已按院系过滤（只读部分已做）；管理员新增、修改、注销自习室和开放时间的功能还没做，见 TASK-014
tasks: [TASK-014]
---

# REQ-M1-02 自习室与开放时间；院系自习室只对本院系开放

## 描述

管理员维护可用的自习室和每间的开放时间。属于院系的自习室只有本院系学生能看到和预约。

## 验收标准

1. 管理员可以维护自习室，包括开放时间 `openFrom` / `openTo` 和所属院系 `departmentId`。
2. 学生看到的列表只有全校开放的自习室和本院系的自习室。
3. 学生按编号访问其他院系的自习室，返回 404（而不是 403，避免暴露这间自习室存在）。

## 实现

- `apps/m1-seat/src/rooms/room-visibility.ts`（谁能看到哪间自习室）
- `apps/m1-seat/src/rooms/rooms.repository.ts`

## 验证

- `room-visibility.spec.ts`
- `rooms.int-spec.ts › hides the CS room from an EE student`
- `rooms.int-spec.ts › answers 404 for a department room`

## 原话

> 任务书附件 1 第 1.1 条（O-1.1）：可以设定可用的自习室、自习室开放时间。
>
> 任务书附件 1 基本概念（O-0.1）：……自习室可以是学校统一管理的，也可以是属于院系的。对于属于院系的自习室只对本院系的同学开放。自习室的登记、注销、可用性维护由管理员统一管理。
