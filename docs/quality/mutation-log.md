# 变异测试与破坏实验记录

> 任务书："测试必须确实验证了行为……验证手段：故意破坏实现，观察测试是否失败。" 本文件记录两类证据：Stryker 自动变异（`pnpm mutation`）和人工破坏实验。每次 Review 前追加一节。

## 2026-10-25 · base repo 基线

### Stryker（Vitest 4.1，Stryker 10.0，`inPlace: true`）

| 包 | 变异体 | 杀死 | 存活 | 得分 | 存活变异体说明 |
|---|---|---|---|---|---|
| `apps/m1-seat` | 50 | 49 | 1 | **98.0%** | `rooms.service.ts:28` 的 `"room not found"` 文案被改写后测试仍通过：测试只断言异常类型。可接受（文案不是契约），不补测。 |
| `packages/contracts` | 30 | 29 | 1 | **96.7%** | `envelope.ts` 中 `fail()` 的 `details === undefined` 分支的一个等价变异。其余 4 个文件只有 schema 声明，无可变异语句（n/a）。 |
| `packages/auth` | 109 | 98 | 9（+1 超时，+1 无覆盖） | **90.8%** | `decorators.ts` 无覆盖（装饰器工厂，由集成测试覆盖）；`jwt-auth.guard.ts` 5 个存活集中在错误信息字符串与 `bearerToken` 的空白处理；`auth-options.ts` 2 个是 `trim()` 相关。下一轮补 `bearerToken` 边界测试。 |

命令：`pnpm --filter <pkg> mutation`，HTML 报告在各包 `reports/mutation/index.html`（不入库）。

### 人工破坏实验

| # | 破坏 | 预期 | 结果 | 证据 |
|---|---|---|---|---|
| 1 | `apps/m1-seat/src/rooms/room-visibility.ts` 中 `canSeeRoom` 对院系房间的判断取反 | `room-visibility.spec.ts` 失败 | 失败 1 条：`allows the caller's own department room and denies another department's` | 单元测试输出（2026-10-25） |
| 2 | `apps/m1-seat/src/rooms/rooms.repository.ts` 中 `findSeats` 忽略 `hasPower` 过滤 | `rooms.int-spec.ts` 失败 | 失败 1 条：`lists active seats and applies hasPower`，`expected ['01','02'] to deeply equal ['01']` | 集成测试输出（2026-10-25） |

### 结论与待办

- 单元层的变异得分与"测试能失败"的要求一致；适配层（控制器、仓储）由集成测试与破坏实验 2 覆盖。
- 待办（TASK-060）：auth 包补 `bearerToken` 的空白与大小写边界测试；platform、m2、m3 在业务逻辑落地后纳入 `pnpm mutation`。
- 工具说明：Stryker 在 Vitest 5 下不能激活变异体（全部存活、每个变异体 0 个测试），已把 Vitest 固定在 4.x（`pnpm-workspace.yaml` catalog）。

## 2026-10-25 · TASK-017 座位平面图（MR 1）

| # | 破坏 | 预期 | 结果 |
|---|---|---|---|
| 3 | `apps/m1-seat/src/rooms/seat-power.ts` 中覆盖判定由 `<=` 改为 `<`（边界座位不再算覆盖） | 单元与集成测试都失败 | 单元 6 条失败（边界、range=1 相邻桌、推导与筛选），集成 2 条失败（`returns seats with positions, derived power`、`applies hasPower=true`）；恢复后 27 单元 + 9 集成全部通过 |

## 2026-11-05 · TASK-010 预约核心（MR A）

| # | 破坏 | 预期 | 结果 |
|---|---|---|---|
| 4 | 从迁移 `add_reservations` 中删掉 `seat_statuses_no_overlap` 排他约束后重放测试库 | 并发用例失败 | `lets exactly one of ten concurrent requests succeed` 失败：10 个请求全部 201；`rejects an overlapping reservation` 也失败（409 变 201）。恢复约束后 18 条集成测试全部通过。证明防重复预约的是数据库约束而不是应用代码 |

## 2026-11-05 · TASK-019 时间优先交互

| # | 破坏 | 预期 | 结果 |
|---|---|---|---|
| 5 | `apps/m1-seat/src/rooms/seat-availability.ts` 中"状态在 from 时刻已生效"的判断由 `status.from > from` 改为 `>=`（恰好从所选时间开始的预约被当成"晚些才开始"，座位变成 FREE） | 单元与集成测试都失败 | 单元 6 条失败（RESERVED / MINE / BLOCKED / 优先级 / 晚开始忽略 / service 附加状态），集成 2 条失败（`marks each seat MINE, BLOCKED, RESERVED or FREE`、`shows the same reservation as RESERVED to another student`）；恢复后 38 单元（rooms 目录）+ 23 集成全部通过 |

## 2026-11-12 · TASK-031 报修上报与派单（评审前）

命令：`pnpm --filter @campus/m3-repair mutation`、`pnpm --filter @campus/platform mutation`、`pnpm --filter @campus/m1-seat mutation`、`pnpm --filter @campus/contracts mutation`。

| 包 | 杀死 / 存活 / 无覆盖 | 得分 | 说明 |
|---|---|---|---|
| M3 | 55 / 6 / 0 | 90.16% | `tickets.service.ts` 为 82.61%；补齐派单期限等于当前时刻和上游房间 id 不一致的测试后，相应分支变异被杀死。4 个存活变异仅改写错误文案；状态机的 2 个存活变异属后续 SLA 任务。 |
| platform | 24 / 1 / 1 | 92.31% | 新增的 `users.service.ts` 为 100%；其余是原登录服务的日志文案与默认期限分支。 |
| M1 | 298 / 38 / 41 | 79.05% | 本次新增的内部查询由数据库集成测试覆盖；单元变异中的无覆盖主要来自既有 `settings.service.ts` 与适配层边界。 |
| contracts | 55 / 20 / 0 | 73.33% | 本次新增的 M3 schema 和查询 DTO 无可变异语句；存活变异主要在既有 M1 时间窗口错误细节。 |

Stryker 报告留在各包的 `reports/mutation/`，不纳入版本管理。

## 2026-11-12 · TASK-032 维修状态与事件追溯（评审前）

命令：`pnpm --filter @campus/m3-repair mutation`。

| 包 | 杀死 / 存活 / 无覆盖 | 得分 | 说明 |
|---|---|---|---|
| M3 | 57 / 6 / 0 | 90.48% | 新增的 service 转发与管理员判定变异均被杀死；4 个存活变异仅改写错误文案，另 2 个属于后续 SLA 任务的既有状态机判断。 |

## 2026-11-21 · TASK-035 验收与评价接口（评审前）

命令：`pnpm --filter @campus/m3-repair mutation`、`pnpm --filter @campus/contracts mutation`。

| 包 | 杀死 / 存活 / 无覆盖 | 得分 | 说明 |
|---|---|---|---|
| M3 | 60 / 6 / 0 | 90.91% | 新增 accept/reject 与列表的转发、权限分支被单测杀死；存活变异为既有错误文案与状态机边界。 |
| contracts | 55 / 20 / 0 | 73.33% | 新增的 M3 验收 schema 无可变异语句；存活变异集中在既有 M1 时间窗口文案与边界。 |

## 2026-11-21 · TASK-033 SLA 超时升级（评审前）

命令：`pnpm --filter @campus/m3-repair mutation`。

| 包 | 杀死 / 存活 / 无覆盖 | 得分 | 说明 |
|---|---|---|---|
| M3 | 146 / 11 / 0 | 92.99% | `sla.service.ts` 为 93.41%，`notifier.ts` 为 66.67%（唯一存活变异只改写占位日志文案）；`ticket-status.ts` 为 100%。存活变异集中在既有错误文案与部分定时器条件分支。 |

## 2026-11-21 · TASK-034 M3→M1 写回（评审前）

命令：`pnpm --filter @campus/m3-repair mutation`。

| 包 | 杀死 / 存活 / 无覆盖 | 得分 | 说明 |
|---|---|---|---|
| M3 | 171 / 18 / 5 | 88.14%（覆盖 90.48%） | 新增 `seat-blocker.ts` 为 64.71%，存活与无覆盖变异主要是 HTTP 适配器的错误分支和响应解析细节；`sla.service.ts` 仍为 93.41%。端到端写回行为由集成测试与替身验证，M1 接口联调待 TASK-015。 |

## 2026-12-20 · TASK-021 / REQ-D2-02 房间内部查询补齐（评审前）

命令：`pnpm --filter @campus/contracts mutation`、`pnpm --filter @campus/m1-seat mutation`、`pnpm --filter @campus/m2-room mutation`。

| 包 | 杀死 / 存活 / 无覆盖 | 得分 | 说明 |
|---|---|---|---|
| contracts | 58 / 20 / 0 | 74.36% | 新增 `RoomLookupV2` 及容量一致性校验；新增的 3 个变异均被契约测试杀死，存活仍为既有的 M1 时间窗口校验文案与 envelope 分支。 |
| M1 | 302 / 39 / 34 | 80.53%（覆盖 88.56%） | `rooms.service.ts` 为 95.12%；`lookup` 的返回字段变异均被杀死，单次快照查询由单测调用检查与数据库集成测试覆盖，存活的是异常文案。其余既有测试债不变。 |
| M2 | 169 / 42 / 9 | 76.82%（覆盖 80.09%） | `http-room-lookup.ts` 为 62.96%（覆盖 73.91%）；缺少预约字段的响应被新增测试拒绝，存活与无覆盖集中在 HTTP 适配器的既有错误分支和配置分支。其余变更新增自并行合入的 M2 审批功能。 |

## 2026-12-20 · TASK-042 通知后台与收件箱（评审前）

命令：`pnpm --filter @campus/contracts mutation`、`pnpm --filter @campus/platform mutation`。

| 包 | 杀死 / 存活 / 无覆盖 | 得分 | 说明 |
|---|---|---|---|
| contracts | 69 / 20 / 0 | 77.53% | 新增 `notifications.ts` 为 100%；新增的模板、去重、字段和长度约束变异均被契约测试杀死，存活仍为既有的 M1 时间窗口文案。 |
| platform | 65 / 1 / 1 | 97.01%（覆盖 98.48%） | 新增 `notification-templates.ts` 与 `notifications.service.ts` 均为 100%；剩余存活和未覆盖来自既有 `auth.service.ts` 的默认期限与配置分支。 |

## 2026-12-22 · TASK-015 座位下架接口（评审前）

命令：`pnpm --filter @campus/contracts mutation`、`pnpm --filter @campus/m1-seat mutation`。

| 包 | 杀死 / 存活 / 无覆盖 | 得分 | 说明 |
|---|---|---|---|
| contracts | 69 / 20 / 0 | 77.53% | 新增的 `SeatBlockRule`、`ReservationCancelReason` 只是常量，不产生变异；存活仍为既有的 M1 时间窗口文案。 |
| M1 | 434 / 63 / 34 | 81.80%（覆盖 87.37%） | 新增 `seat-status/` 为 84.81%：`room-blocks.ts` 87.50%，`seat-status.service.ts` 79.63%。第一轮发现"维修中再来维修、只有借用时再来借用、维修中已有其他借用、开始等于结束"改坏后没有测试失败，补了 4 组测试，`room-blocks.ts` 存活从 18 降到 13。剩余存活是同时开始时的比较边界、多余的过滤等改与不改结果相同的变异，以及服务层的错误文案和传给数据库层的参数（由 `seat-status.int-spec.ts` 用真实数据库覆盖，变异测试只跑单元测试）。 |

## 2026-12-23 · M2（TASK-021～024 交付）

### Stryker（Vitest 4.1，`apps/m2-room`）

| 包 | 变异体 | 杀死 | 存活 | 得分 | 存活变异体说明 |
|---|---|---|---|---|---|
| `apps/m2-room` | 345 | 258 | 65（+22 无覆盖） | **74.78%** | `booking-status.ts` 100%、`booking-validation.ts` 85.71%；存活集中在 `bookings.service.ts`（27，异常映射分支）、`http-seat-blocker.ts` / `http-room-lookup.ts`（13，fetch 异常路径）、`expiry.service.ts`（8，定时器边界）。核心状态机与校验逻辑已达高击杀率，异常分支补强列入后续迭代。 |

命令：`pnpm --filter @campus/m2-room mutation`，HTML 报告在 `apps/m2-room/reports/mutation/index.html`（不入库）。

### 人工破坏实验

| # | 破坏 | 预期 | 结果 | 证据 |
|---|---|---|---|---|
| 1 | `booking-validation.ts` 容量判断 `>` 改为 `<=` | 容量校验测试失败 | 失败（AC-06 超容量用例） | 单元测试输出（TASK-021） |
| 2 | `bookings.service.ts` 审批中间级推进改为不推进 | AC-01（中间级保持 PENDING、currentLevel+1）失败 | 失败 | 单元测试输出（TASK-022） |
| 3 | 过期条件 `<=` 改为 `<` | "等于截止时间也过期"用例失败 | 失败 | 单元测试输出（TASK-023） |
| 4 | `seat-blocker.ts` block 触发条件放宽为任意 PENDING 变更 | "中间级不调用 block"用例失败 | 失败 | 单元测试输出（TASK-024） |

### 结论与待办

- M2 的审批状态机与输入校验已被测试充分覆盖；service 异常映射与 HTTP 适配器异常路径的存活变异体列入下一轮补强（不阻塞交付）。
- REQ-X-02 端到端联调待 TASK-015（M1 block/release）完成后补演示脚本，见 `docs/requirements/not-done.md`。

## 2026-12-24 · M1 这一期（TASK-011 至 TASK-084）提交前

命令：`pnpm --filter @campus/m1-seat mutation`、`pnpm --filter @campus/contracts mutation`、`pnpm --filter @campus/platform mutation`、`pnpm --filter @campus/auth mutation`。

先跑一轮，按存活和无覆盖补测试，再对改了测试的三个包重跑。表里"杀死 / 存活 / 无覆盖"是重跑后的数字。

| 包 | 杀死 / 存活 / 无覆盖 | 得分（补测试前 → 后） | 说明 |
|---|---|---|---|
| M1 | 1251 / 185 / 65 | 82.61% → **83.34%**（覆盖 87.12%） | 补了 `admin-violations.service.ts`（0% → 100%，原来只靠数据库测试）、权限客户端在没配置地址和失败状态码时不去问、权限检查遇到其他错误不当成 503、单间统计按这一间查、翻页参数只给一半时从最新开始。无覆盖主要是 `screen-link.ts`（命令行脚本，24 个）和 `settings.service.ts` 的校验分支（数据库测试覆盖）。存活多为报错文案；`stats-rules.ts` 的 `bar && slot`、`to > from` 两处是等价变异（改了结果不变）。 |
| contracts | 225 / 32 / 3 | 72.92% → **86.54%** | 新增 `roles.spec.ts`（`roles.ts` 0% → 100%）；`squaredDistance`、`isCoveredBy` 从 M1 搬过来后一直没有契约测试，补上。存活集中在时间窗口和统计日期范围的报错文案、报错字段路径。 |
| platform | 151 / 14 / 1 | 83.73% → **90.96%** | 新增 `role-manager.guard.spec.ts`（0% → 83.3%）；`roles.service.ts` 补了"其他数据库错误原样抛出"、"内置角色只改说明也拒绝"。剩下的是报错文案。 |
| auth | 127 / 11 / 1 | **91.37%**（没改测试，没重跑） | 和上次一样，存活在错误信息和 `trim()`。 |

### 这一期的人工破坏实验（详见各 ADR 的"验证"）

| 任务 | 破坏 | 结果 |
|---|---|---|
| TASK-083 | 违约作废当成没作废 / 按 UTC 切天 / 去掉"看运营统计"权限检查 / 利用率算上停用座位 | 都被 `stats.int-spec.ts` 抓到 |
| TASK-083 | 钟点图查询不再去掉取消的预约 | 没失败：汇总时也会去掉，两层把关，结果不变 |
| TASK-016 | 翻页不管同一时刻开始的预约 | `reservations.int-spec.ts` 失败 |
| TASK-016 | 总数不按院系过滤 | `rooms.int-spec.ts` 2 个失败 |
| TASK-084 | 去掉页面出错兜底 | `smoke.spec.ts` 出错测试失败（白屏） |
| TASK-084 | M2 借用测试跑在没有写回代码的老 M2 上 | 失败在"座位应为整间借用"一步 |

## 2026-12-30 · RBAC 继承和约束（TASK-088）提交评审前

Stryker（Vitest 4.1），只跑这次改到的两个包。

| 包 | 杀死 / 存活 / 无覆盖 | 得分（补测试前 → 后） | 说明 |
|---|---|---|---|
| platform | 306 / 24 / 1 | 90.53% → **92.45%** | 新增 `role-rules.ts`（96.97%）、`role-changes.ts`（95.41%）。第一轮的存活暴露两处多余代码，已删掉：`roles.service.ts` 分角色时重复处理"角色不存在"（共用的错误转换已经处理）；`role-rules.ts` 查环时先改写角色自己的继承（环要先回到这个角色，它自己的继承不影响结果）。又补了多个名字的连接、去掉互斥的记录。剩下的是报错文案，和 `pairOf` 里 `<` 改成 `<=` 的等价变异（两个代码相同时结果一样）。 |
| contracts | 231 / 32 / 3 | 86.54% → **86.84%** | `roles.ts` 100%（新字段、新规则名、变更记录的格式都有测试）。存活和上次一样，集中在时间窗口和统计日期的报错文案。 |
