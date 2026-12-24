---
id: REQ-M1-03
title: 新建角色并配置权限
type: original
source: [O-1.2]
origin:
  by: 任务书
  date: 2026-10-08
status: 已实现
note: M1 的管理功能立刻生效；M2、M3 仍按令牌里的内置角色判断，去掉角色后在那里最多还能用到令牌过期（8 小时，TASK-044）
tasks: [TASK-040]
adr: [ADR-0026]
---

# REQ-M1-03 新建角色并配置权限

## 描述

管理员可以新建角色，例如教室管理员（管理自习室和座位）、运营管理员（查看统计和预约情况），并给每个角色配置能做的事。

## 验收标准

1. 新建一个角色并分配权限后，拥有这个角色的用户马上就能做这些事，不需要重新登录；去掉角色或权限后，马上就不能做了。
2. 带新建角色的用户能正常登录；一个角色都没有的用户也能登录，当普通用户用。
3. 公共层暂时不可用时，M1 的管理操作被拒绝并说明原因，学生预约不受影响。

## 实现

- 公共层 `apps/platform/src/roles/`：角色和权限的管理接口（`/api/platform/roles`）、找人和分配角色（`/api/platform/users`）、给服务用的权限查询（`/api/platform/users/internal/:id/permissions`）；只认数据库里还在的系统管理员（`role-manager.guard.ts`）
- 契约 `packages/contracts/src/roles.ts`；令牌里的角色放宽（`auth.ts › RoleCodeSchema`）
- M1 `apps/m1-seat/src/permissions/`：每次管理操作问公共层（`permission-client.ts`），按权限放行（`permission.guard.ts`），`GET /api/m1/me/permissions`
- 前端 `apps/web/src/features/m1/admin/`：角色和权限页 `AdminRolesPage.tsx`、用户页 `AdminUsersPage.tsx`；管理入口和各页按权限显示
- 决策记录 ADR-0026

## 验证

- 公共层 `roles.service.spec.ts`、`roles.int-spec.ts`（真实数据库：只认数据库里的系统管理员、新建和修改和删除马上生效、内置角色和系统管理员的限制、最后一个系统管理员、带新角色和没有角色的人能登录、内部查询只给服务用）
- M1 `permissions.spec.ts`、`admin-rooms.int-spec.ts › follows a permission given or taken away at once, without a new token`、`refuses management with 503 while platform cannot say who may do what`
- 前端 `admin.model.spec.ts`、`roles-admin.model.spec.ts`、`admin-api.spec.ts`
- 端到端 `admin.spec.ts › a role made and given by an administrator applies at once, and so does taking it away`

## 原话

> 任务书附件 1 第 1.2 条（O-1.2）：可以设定新的角色权限，例如，教室管理员（管理自习室及座位）、运营管理员（查看统计数据和预约情况）等，每个角色拥有自己的权限以及能够管理或参与的内容。
>
> 2026-12-24 组长在"改了角色或权限后，多久生效？"中选择：立刻生效（推荐）。

## 变更历史

| 日期 | 改了什么 | 原话或依据 | 提出人 |
|---|---|---|---|
| 2026-12-24 | 由 M1 自己做（原来任务表写给模块组 2，没人领），排在运营看板之前 | 组长在"任务书里 M1 的第 1 条"管理员管理角色和权限、新建角色"（REQ-M1-01、03），实际要在公共层做，任务表里写给了模块组 2，但没人领。怎么办？"中选择：M1 自己做；组长在"角色和权限由 M1 自己做，安排在什么时候？"中选择：运营看板之前做（推荐） | 组长 |
| 2026-12-24 | 改了立刻生效：M1 每次管理操作都问公共层（第 1 条） | 组长在"改了角色或权限后，多久生效？"中选择：立刻生效（推荐） | 组长 |
| 2026-12-24 | AI 补充：没有角色的用户也能登录；公共层不可用时管理操作一律拒绝（第 2、3 条） | 方案 `方案/TASK-040 角色和权限.md`，待组长测试时确认 | AI 提议 |
| 2026-12-24 | 角色和权限做完，状态改为已实现；M2、M3 的令牌缺口写在说明里 | ADR-0026；安全审查指出 M2、M3 仍信任令牌里的角色 | AI 提议 |
