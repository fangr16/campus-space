---
id: REQ-M1-04
title: 预约：整点为单位，一次最多 4 小时且可调
type: original
source: [O-2]
origin:
  by: 任务书
  date: 2026-10-08
status: 已实现
tasks: [TASK-010, TASK-013]
adr: [ADR-0009, ADR-0023, ADR-0024]
---

# REQ-M1-04 预约：整点为单位，一次最多 4 小时且可调

## 描述

学生查看可用的自习室并预约座位。每次预约以整点小时为单位，一次最多 4 小时，这个上限管理员可以调整。开始前可以取消；开始以后、签到之前也可以取消，不记违约。签到以后不能取消，也不做"提前离开"（组长 2026-12-22 决定）。

## 验收标准

1. 不是整点、超过时长上限、超出开放时间、时间已过去的预约都被拒绝，并在返回的 `details.rule` 里写明违反了哪条规则。
2. 同一个人在同一时段只能预约一个座位；同一个座位在同一时段只能被预约一次。
3. 多人同时抢同一个座位，恰好一人成功。
4. 预约成功后，在座位状态表 `seat_statuses` 写一行，来源 `source` 为 `M1_RESERVATION`。
5. 系统管理员可以修改 `maxHours` 等参数，修改后预约规则随之变化；其他人（包括自习室管理员）不能改。
6. 签到截止前（开始后 15 分钟；开始以后才约的，下单后 15 分钟）、还没签到的预约都能取消，不记违约；开始前签到的，开始前还能取消；开始以后已签到的不能取消。学生取消、自动取消和签到同时发生时，只有一个生效。没装签到屏幕的自习室也按同一个截止时间。
7. 已经开始的时段在开始后 15 分钟内都能约，约到的人从下单起有 15 分钟签到（见 REQ-M1-05）；结束在半夜 12 点的时段算当天 24:00。
8. 最远约到后天（含今天共 3 天）；同一个人同时最多持有 3 个还没开始的预约。两个数都是系统管理员可调的参数。
9. 同一个人同时发很多请求，也只能在同一时段约到一个座位，也不会超过上限。

## 实现

- `apps/m1-seat/src/reservations/`、`apps/m1-seat/src/settings/`
- 数据库迁移 `add_reservations`（用数据库约束保证同一座位时段不重叠）
- 前端 `apps/web/src/features/m1/RoomSeatsPage.tsx`、`SelectionCard.tsx`、`MyReservationsPage.tsx`

## 验证

- `reservation-rules.spec.ts`、`reservations.service.spec.ts`、`reservation.model.spec.ts`
- 开始前签到的还能取消（第 6 条）：`reservation-rules.spec.ts › lets an early check-in be cancelled until the start, then keeps the seat`、`reservations.int-spec.ts › cancels an early check-in before the start, without a violation`、`my-reservations.model.spec.ts`
- `reservations.int-spec.ts`，其中 `lets exactly one of ten concurrent requests for the same seat succeed` 验证 10 人同时抢座；`gives only one of two parallel requests for two seats…` 和 `lets a student hold three reservations that have not started, even when five arrive at once` 验证同一个人并发请求；`honours a lower maxHours set by a system administrator, and lets nobody else change it` 验证参数权限
- `reservation-rules.spec.ts` 里签到关闭边界和可预约天数的测试
- `reservation-rules.spec.ts › cancelRule`（取消截止的边界、晚约、已签到）
- `reservations.int-spec.ts` 里 `lets a student who cannot come cancel after the start…`、`refuses once check-in has closed, and keeps a checked-in seat`，以及学生取消和自动取消、和签到同时发生的两个测试（各 20 轮）
- 端到端 `e2e/tests/reservations.spec.ts`：选时段、在平面图上预约、在列表里取消；同一人重叠预约时的提示和从平面图取消

## 原话

> 任务书附件 1 第 2 条（O-2）：预约功能：学生则可以查看可用自习室，并预约自习时间。为了提高座位利用率并考虑减少学生连续学习造成的疲劳，每次预约均以整点小时为单位，最多一次性预约4小时（系统参数可调）。

## 变更历史

| 日期 | 改了什么 | 原话或依据 | 提出人 |
|---|---|---|---|
| 2026-12-22 | 开始以后、签到之前也能取消，不记违约（第 6 条） | 组长在"开始以后、签到之前，学生知道自己来不了，能不能取消？"中选择：能取消，不记违约 | 组长 |
| 2026-12-22 | 不做"提前离开"（原描述里"开始后的提前结束随签到一起做"撤回） | 组长在"要不要做'提前离开'？"中选择：不做 | 组长 |
| 2026-12-23 | 最远约到后天、同时最多 3 个未开始的预约，都做成可调参数（第 8 条） | 组长在"每个学生的预约上限怎么定？"中选择：提前 3 天，同时 3 个 | 组长 |
| 2026-12-23 | 全校的预约参数只有系统管理员能改（第 5 条） | 组长在"全校的预约参数谁能改？"中选择：只有系统管理员 | 组长 |
| 2026-12-23 | AI 补充：签到关闭后不能再约（第 7 条）；同一个人的并发请求也守住规则（第 9 条） | 整体检查发现：14:20 还能约 14:00 的时段，一分钟后就被自动取消、记违约；并发请求能约到两个座位（ADR-0023） | AI 提议 |
| 2026-12-23 | AI 补充：第 7 条从"签到关闭前都能约"改为"开始后 10 分钟内能约" | 代码审查指出 14 分 59 秒约的人只剩 1 秒签到，必然被记违约；待组长测试时确认 | AI 提议 |
| 2026-12-23 | 第 7 条改回"开始后 15 分钟内都能约"，撤回 AI 提议的 10 分钟；晚约的人从下单起有 15 分钟签到 | 组长 2026-12-23："宽容一点，别搞那么严格的违约。比如放宽到前后15分钟都行。"，并在"已经开始的时段，怎么约、怎么算签到截止？"中选择：开始后15分钟内能约，下单后有15分钟签到 | 组长 |
| 2026-12-23 | 第 6 条的取消截止跟着签到截止走：晚约的到下单后 15 分钟 | 组长 2026-12-23 在"已经开始的时段，怎么约、怎么算签到截止？"中选择：开始后15分钟内能约，下单后有15分钟签到（ADR-0024） | 组长 |
| 2026-12-23 | AI 补充：开始前就签到的也不能取消；学生取消、自动取消和签到同时发生只有一个生效（第 6 条） | 组长决定不做"提前离开"，签到以后取消等于提前离开；并发时不能出现"学生取消了却记了违约"（ADR-0024），待组长测试时确认 | AI 提议 |
| 2026-12-24 | 开始前签到的，开始前还能取消，不记违约（第 6 条，原来签到后一律不能取消） | 组长在"开始前已经签到的预约，还能不能取消？"中选择：开始前还能取消 | 组长 |
| 2026-12-24 | 组长确认：没装签到屏幕的自习室，签到截止后同样不能取消（第 6 条） | 组长在"没装签到屏幕的自习室，签到截止后能不能取消？"中选择：不能，和别的一样（现在这样） | 组长 |
