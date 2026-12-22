# 决策记录（ADR）

任务书要求"理解和评估 AI 给出的候选方案，而非直接接受 AI 首次给出的方案"，并要求公共层归属等决策"形成书面决策记录"。这个目录就是那份证据。

## 目录即状态

```
adr/
  proposed/     提出后待评审；组会或 MR 评审通过后移入 implemented/
  implemented/  已决定并已落地；内容与实际一致，反悔要写新 ADR 并互相链接
  rejected/     被否决但理由仍有价值（防止以后再踩）
```

文件名 `yyyy-mm-dd-<topic>.md`，日期为首次提出日；文件内 `Status:` 必须与所在目录一致，`pnpm verify:docs` 会检查。

## 必填结构

```markdown
# ADR-NNNN: 标题

Status: proposed | implemented | rejected
Date: yyyy-mm-dd
Related: REQ-xx / TASK-xx / 其他 ADR

## 问题
## 决定            （proposed 状态写 "## 方案"）
## 备选方案        （至少一个，并说明为什么落选）
## 后果
## 验证
```

写 ADR 用 `.agents/skills/write-adr` skill。

## 索引

| 编号 | 主题 | 状态 |
|---|---|---|
| ADR-0001 | [公共层 D 的归属](proposed/2026-10-25-public-layer-ownership.md) | proposed（待组会确认） |
| ADR-0002 | [技术栈：全 TypeScript](implemented/2026-10-25-tech-stack.md) | implemented |
| ADR-0003 | [服务形态：每模块一个服务](implemented/2026-10-25-service-topology.md) | implemented |
| ADR-0004 | [托管与流水线：只用 CodeArts](implemented/2026-10-25-hosting-and-pipeline.md) | implemented |
| ADR-0005 | [测试有效性：80% 覆盖 + 变异测试](implemented/2026-10-25-test-effectiveness.md) | implemented |
| ADR-0006 | [分支与合并策略](implemented/2026-10-25-branching-and-merging.md) | implemented |
| ADR-0007 | [座位平面图与插座覆盖范围的数据模型](implemented/2026-10-25-seat-layout-model.md) | implemented |
| ADR-0009 | [座位预约的数据模型、并发控制与参数](implemented/2026-11-05-reservation-model.md) | implemented |
| ADR-0010 | [时间优先的预约交互与按时段计算的座位状态](implemented/2026-11-05-time-first-reservation-ux.md) | implemented |
| ADR-0011 | [M3 报修通过内部只读接口校验主数据](implemented/2026-11-12-m3-master-data-validation.md) | implemented |
| ADR-0012 | [M3 维修进度使用明确操作接口](implemented/2026-11-12-m3-progress-actions.md) | implemented |
| ADR-0014 | [M3 验收评分与返工原因的记录方式](implemented/2026-11-21-m3-acceptance-rating.md) | implemented |
| ADR-0015 | [M3 向 M1 写回座位下架的触发与失败补偿](implemented/2026-11-21-m3-m1-writeback.md) | implemented |
| ADR-0013 | [M3 SLA 超时升级的幂等与通知边界](implemented/2026-11-21-m3-sla-escalation.md) | implemented |
| ADR-0016 | [房间内部查询以新增 V2 契约补齐预约校验字段](implemented/2026-12-20-room-lookup-v2-contract.md) | implemented |
| ADR-0017 | [站内通知采用固定模板与数据库幂等投递](implemented/2026-12-20-notification-idempotency.md) | implemented |
| ADR-0018 | [业务需求每条单独一个文件，用命令检查和生成总表](implemented/2026-12-22-requirement-files.md) | implemented |
| ADR-0019 | [整间下架单独记录，座位占用由下架记录推算；维修优先](implemented/2026-12-22-room-blocks.md) | implemented |

> ADR-0002 到 0006 是组长在搭建 base repo 时做的启动决策，已随仓库落地，因此直接记为 implemented。任何组员可以提出新的 ADR 取代它们。
