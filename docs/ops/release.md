# 发布与回滚

> 任务书："部署版本有可追溯的标记（tag）；能从部署回溯到对应提交，并说明每次发布包含哪些变更。" "生产环境需人工审批后发布；应可回滚；能说明当前运行的是哪个版本。"
>
> 做法见 [ADR-0033](../adr/proposed/2026-12-30-github-actions-delivery.md)，环境见 [environments.md](environments.md)。录视频时的操作顺序见 [demo-pipeline.md](demo-pipeline.md)。

## 流水线

| 什么时候 | GitHub 上跑什么 | 在哪台机器 | 结果 |
|---|---|---|---|
| 每个 PR | `CI`：检查、单元、集成、构建、端到端；`Images`：构建 5 个镜像，在空库上重放 | GitHub 的机器 | PR 上显示红绿，不阻止合并 |
| 合并到 `main` | `CI`；`Release`：构建镜像 → 空库重放 → 推到 ghcr.io → 部署测试环境 | 前三步在 GitHub 的机器，部署在组长电脑 | 测试环境（8081）更新到这次的提交号 |
| 推送 `v*` 标签 | `Release`：同上，镜像用版本号标记 → **等组长批准** → 部署生产环境 | 同上 | 生产环境（8080）更新到这个版本 |
| 手动运行 `Deploy` | 选环境和镜像标签，部署那个版本；生产环境同样要批准 | 组长电脑 | 用来回滚 |

每次部署由 `deploy/scripts/deploy.sh` 完成：拉镜像 → 一次性容器迁移数据库并补种子数据 → 启动服务 → `smoke.sh` 检查四个服务都正常、版本号对得上。冒烟不过就记为失败，`.current-tag` 不变。

## 版本标识

- 测试环境：`IMAGE_TAG` = 7 位提交号。
- 生产环境：组长打标签 `v0.<迭代>.<修订>`（如 `v0.1.0`），`IMAGE_TAG` = 标签。
- 运行中的版本：每个服务 `GET /api/<svc>/version` 返回 `{ sha, tag, buildTime, startedAt }`，前端页脚显示"服务: 提交号@标签"。组长电脑上 `%USERPROFILE%\campus-space-envs\<环境>\releases.log` 记录每次部署的开始、成功和失败。
- 从版本找提交：标签和提交号都能在 GitHub 上直接打开；`Release` 的运行记录里能看到这次部署了哪个提交。

## 发布步骤（生产）

1. 确认执行器窗口开着（`%USERPROFILE%\actions-runner\run.cmd`），GitHub 仓库 Settings → Actions → Runners 里显示 Idle。
2. 确认这个提交在测试环境上已经是绿的。
3. 在 `main` 上打标签并推送：`git tag -a v0.2.0 -m "..." && git push origin v0.2.0`。
4. 在本文件下方追加一行发布记录，写明包含哪些 PR 和需求。
5. 打开这次的 `Release` 运行，镜像测完传完后，点 **Review deployments** → 勾选 `production` → **Approve and deploy**。
6. 部署完成后打开 http://localhost:8080，页脚四个服务都显示新版本号。

## 回滚

两种做法，效果一样：

- **在 GitHub 上**（演示用这个）：Actions → `Deploy` → **Run workflow**，环境选 `production`，标签填上一个版本（如 `v0.1.0`），然后批准。
- **在组长电脑上**：Git Bash 里 `APP_DIR=~/campus-space-envs/production bash deploy/scripts/rollback.sh`，回到 `releases.log` 里上一个成功的版本；也可以在后面加上指定的标签。

回滚只换镜像，不回退数据库结构：`prisma migrate deploy` 只向前。按 Prisma 文档，数据库里已执行、旧版本里没有的迁移不会报错，第一次回滚演练时要实测确认。所以每次迁移都要和上一个版本的代码兼容（先加后删，见 [deploy-window.md](deploy-window.md)）。含破坏性结构变更的发布，要在记录里注明"不能回滚到 vX 之前"。

## 发布记录

| 日期 | 环境 | 版本 | 包含 | 迁移 | 操作人 / 审核人 | 结果 |
|---|---|---|---|---|---|---|
| 2026-10-25 | 本机 | base repo（12 commits） | 仓库骨架、M1 只读切片、登录 | `platform` / `m1` / `m2` / `m3` 各 `init` | 组长 | 本机 e2e 通过 |
| 2026-12-30 | 测试 | `4b52ae6` | 流水线 #23–#26 | 空库全部迁移 | 组长（手动跑 `deploy.sh`） | 成功；自动部署因登录 ghcr.io 被拒失败，#27 修复 |
| 2026-12-30 | 测试 | `496fe28` | #27（部署不再登录镜像仓库） | 无新迁移 | 流水线自动 | 成功，第一次全自动部署 |
| 2026-12-30 | 生产 | `v0.1.0`（`496fe28`） | M1 第二期（#17、#20）和流水线（#23–#27），不含 RBAC | 空库全部迁移 | 组长打标签并批准 | 成功，四个服务报告 `v0.1.0` |
