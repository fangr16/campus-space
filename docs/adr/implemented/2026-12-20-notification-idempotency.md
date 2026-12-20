# ADR-0017: 站内通知采用固定模板与数据库幂等投递

Status: implemented
Date: 2026-12-20
Related: TASK-042、REQ-D3-01、REQ-D3-02、REQ-X-04、[ADR-0003](2026-10-25-service-topology.md)、[ADR-0013](2026-11-21-m3-sla-escalation.md)

## 问题

M3 的 SLA 升级与返工提醒目前只经过占位通知端口写日志，M1 的预约提醒和 M2 的审批结果也没有统一站内消息中心。公共通知需要保证同一业务事件重复上报不会重复打扰用户，调用方不能任意伪造面向用户的文本，用户只能读取自己的消息。首轮还要控制范围：不新增前端页面，也不替业务模块决定发送时机。

## 决定

- platform 的 `notifications` 表每个接收人保存一行消息，含模板键、调用方的事件编号、服务端渲染的标题与正文、创建和已读时间；`(recipientId, eventKey)` 唯一，由 PostgreSQL 约束保证重复或并发重试不重复保存。
- 调用方只能从 `packages/contracts` 的固定模板中选择，并提交有长度限制的业务标识。首轮提供 `repair.sla_escalated` 与 `repair.sla_rework_reminder`，标题正文由 platform 的模板渲染器生成，调用方提交的标题或未知字段会被拒绝。
- 内部发送由 `POST /api/platform/notifications/internal/send` 提供，只接受内部服务令牌；返回实际新建条数，重复调用返回 0。平台同步写入站内消息后即完成本站内渠道投递，不发送邮件或微信。
- 登录用户通过 `GET /api/platform/notifications` 读取自己的最新消息和未读数，通过 `POST /api/platform/notifications/:id/read` 标记已读。已读时间只写一次；别人的消息与不存在的消息统一返回 404。
- 首轮只有平台后台与用户接口。业务模块何时触发、重试与失败补偿由各模块接入时负责；M1、M2 的通知接入与 M3 替换占位适配器都不在本 ADR 的已完成范围内。

## 备选方案

- 调用方直接提交标题和正文：实现简单，但无法保证模板统一，也绕过了 D 的文本所有权，未采用。
- 先查询再插入或只靠应用层去重：并发请求可能同时通过检查；改为数据库唯一约束加跳过冲突插入。
- 消息主表加接收人关联表：规范化更彻底，但首轮只有站内单渠道、单条消息没有共享内容，增加表和关联成本，未采用。
- 用异步队列或 outbox 完成 D 端投递：更利于慢渠道或故障重试，但首轮站内投递只是同步写入 platform 数据库；外部可靠投递与模块 outbox 留到接入时按 ADR-0013 处理。

## 后果

- platform 增加通知表及迁移，需要两名人工评审；不修改种子，不新增环境变量。
- `notifications` 接收人外键指向 platform 用户；同一事件号可向不同接收人各保存一条，同一接收人重放不新增。
- 返回 `created=0` 对调用方表示该事件的该批接收人已经处理，可以安全重试；它不是“通知已读”。
- 本轮不提供删除、恢复未读、管理端查看他人消息、推送渠道或业务模块发信。D-3 服务可独立测试，REQ-D3-02 需页面和三个模块实际接入后才能标为完成。

## 验证

- `packages/contracts/src/notifications.spec.ts`：请求校验、重复接收人拒绝、未知模板和附加字段拒绝、响应时间格式。
- `apps/platform/src/notifications/notification-templates.spec.ts`：两种模板的确定输出及非法数据拒绝。
- `apps/platform/src/notifications/notifications.service.spec.ts`：逐接收人渲染、重放计数、本人收件箱、已读幂等与越权隐藏。
- `apps/platform/src/notifications/notifications.int-spec.ts`：真实 PostgreSQL 上的内部令牌、两次与并发重放、唯一约束、列表隔离、排序、已读与跨用户拒绝。
