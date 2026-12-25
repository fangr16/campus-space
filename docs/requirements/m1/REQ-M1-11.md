---
id: REQ-M1-11
title: 先选时间再选座位的预约方式，手机上也好用
type: derived
parent: [REQ-M1-04, REQ-M1-07]
origin:
  by: 组长
  date: 2026-11-05
  context: 验收第一版预约页面（TASK-010）时
status: 已实现
tasks: [TASK-019, TASK-080]
adr: [ADR-0010, ADR-0020]
---

# REQ-M1-11 先选时间再选座位的预约方式，手机上也好用

## 描述

学生先选日期和开始时间，平面图就按这个时间给每个座位上色：空闲、已被预约、不可用、我的。点一个空闲座位后再选时长，一键确认；点自己的座位可以取消。自习室列表显示所选时间的空位数。手机上也能顺畅使用。

## 验收标准

1. 换一个开始时间，平面图重新上色。
2. 被占用的座位能看到是被谁占用的（M1 个人预约、M2 整教室预约或 M3 维修）以及占到几点。
3. 空闲座位点两次以内就能完成预约；可选的时长只列出这个座位实际空得出来的长度。
4. 自习室列表显示所选时间的空位数。
5. 手机宽度（≤ 412px）下：顶部导航看得见，座位按钮不小于 44px，并且有一个列表视图也能完成预约。

## 实现

- `packages/contracts/src/m1.ts`（`SeatAvailability`、`freeSeatCount`、按时间段查询）
- `apps/m1-seat/src/rooms/seat-availability.ts`
- 前端 `apps/web/src/features/m1/`：`TimeBar`、`SeatMap`、`SeatList`、`SelectionCard`、`time-window.model.ts`

## 验证

- `seat-availability.spec.ts`、`rooms.service.spec.ts`、`rooms.int-spec.ts › availability in a window`
- `time-window.model.spec.ts`、`seat-map.model.spec.ts`
- 端到端 `e2e/tests/reservations.spec.ts`、`e2e/tests/mobile.spec.ts`
- 破坏实验 5（`docs/quality/mutation-log.md`）

## 原话

> 2026-11-05 组长：M1功能交互要重新设计一下，onclick的太夸张了。先做plan，给我确认以后再改代码。
>
> 2026-11-05 组长：M1功能交互要重新设计一下。现在不方便看，体验也不够流畅。先做plan，给我确认以后再改代码。

## 变更历史

| 日期 | 改了什么 | 原话或依据 | 提出人 |
|---|---|---|---|
| 2026-11-05 | 方案阶段确认：先选时间；手机上既能缩放平面图，也有列表视图；全部改动合成一次提交 | 当天确认方案的对话已被自动清理，依据为 ADR-0010 和原 `m1.md` 的细化记录 | 组长 |
| 2026-11-05 | 时长不再和开始时间一起选，改为点了座位之后再选；服务端返回每个座位能空到几点（`freeUntil`） | "时长放在这个地方先选不合适，应该选了座位以后再选时长。" | 组长 |
| 2026-12-22 | 开始时间从下拉框改为一排按钮，每个钟点下方显示那时还空几个座（新增查询 `GET /api/m1/rooms/:id/occupancy`）；整体外观换成设计稿 B（TASK-080） | 组长选定设计稿 B「安静自习」，见 REQ-M1-13 | 组长 |
| 2026-12-23 | 座位图不再给别人的预约编号和 M2、M3 的单号，只说是谁占着（已预约、维修中、被整间借用） | 整体检查（安全）发现会泄露别人的编号（ADR-0023） | AI 提议 |
