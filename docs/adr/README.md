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
| ADR-0020 | [M1 页面采用设计稿 B，只作用于 M1；时间栏的空座数由一次查询算出](implemented/2026-12-22-m1-design-b.md) | implemented |
| ADR-0021 | [签到码每 5 分钟换一次，教室屏幕用专用链接，扫码直达签到](implemented/2026-12-22-check-in.md) | implemented |
| ADR-0022 | [提醒和超时取消由 M1 每分钟检查一次，消息先记在 M1 再交给消息中心](implemented/2026-12-22-reminders-and-no-shows.md) | implemented |
| ADR-0023 | [整体检查后的修正：预约上限、晚约的人有完整签到时间、没装屏幕不算违约、参数只给系统管理员](implemented/2026-12-23-review-fixes.md) | implemented |
| ADR-0024 | [再约由服务器推荐最近能约的时段，签到截止前都能取消，按楼宇筛选](implemented/2026-12-23-rebook-and-late-cancel.md) | implemented |
| ADR-0025 | [M1 管理后台：自习室只注销不删除，平面图整张保存，改动带版本号，违约可以作废](implemented/2026-12-24-m1-management.md) | implemented |
| ADR-0026 | [角色和权限由公共层保存，M1 每次管理操作都问公共层，改了立刻生效](implemented/2026-12-24-roles-and-permissions.md) | implemented |
| ADR-0027 | [运营统计在数据库里分组计数，签到率只算结果已知的预约，只给汇总不给个人](implemented/2026-12-24-operations-stats.md) | implemented |
| ADR-0028 | [上线前加固：自习室按页、预约记录往前翻、页面出错兜底、按实测记录加载速度](implemented/2026-12-24-paging-and-hardening.md) | implemented |
| ADR-0029 | [登录后先进按角色的工作台，M1 页面用侧边栏切换](implemented/2026-12-24-workbench-and-m1-sidebar.md) | implemented |
| ADR-0030 | [需求看板用命令生成到本地，不提交](implemented/2026-12-24-requirement-board.md) | implemented |
| ADR-0031 | [权限按 RBAC 标准设计（核心层）：全系统权限清单，各模块只认权限](implemented/2026-12-30-rbac-core.md) | implemented |
| ADR-0032 | [RBAC 的继承和约束：角色继承、互斥角色、权限变更记录](implemented/2026-12-30-rbac-hierarchy-constraints.md) | implemented |

> ADR-0002 到 0006 是组长在搭建 base repo 时做的启动决策，已随仓库落地，因此直接记为 implemented。任何组员可以提出新的 ADR 取代它们。
