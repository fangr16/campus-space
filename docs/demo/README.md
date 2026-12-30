# 期末 5 项现场演示脚本

> 任务书要求"实际演示（而非截图）"。每项有主讲与备份，备份必须独立跑通一次并录屏。脚本写到"照着念就能做"的程度。姓名待填。

| # | 演示项 | 判定标准 | 主讲 | 备份 | 脚本 |
|---|---|---|---|---|---|
| 1 | 从全新环境开始，通过流水线完成部署 | 清空测试环境（连数据库）→ 在 GitHub 上运行 `Deploy` → 浏览器能登录 | 组长 | 平台 | [demo-1](#演示-1全新环境部署) |
| 2 | 提交一次变更，观察自动触发构建与测试 | 提交 → 构建 → 故意让测试失败 → 后续阶段不执行 → 修复 → 通过 | 平台 | 质量 | [demo-2](#演示-2提交触发构建) |
| 3 | 执行一次包含 schema 变更的部署，说明数据如何演化 | 从历史中挑一次真实迁移，讲清旧数据怎么处理 | 质量 | 平台 | 待写 |
| 4 | 生产环境发布与回退 | 发布新 tag → 批准 → 页脚版本变化 → `Deploy` 回滚 → 版本回到上一 tag | 组长 | 质量 | [demo-pipeline.md](../ops/demo-pipeline.md) 第 3、4 段 |
| 5 | 跨模块链路：模块 A 通过网络调用模块 B，展示状态写回 | M3 工单进入维修中 → M1 座位列表下架；验收 → 恢复 | 模块组 3 + 1 | 模块组 2 | 待写 |

## 演示 1：全新环境部署

> 2026-12-30 起用 GitHub Actions 和组长电脑（[ADR-0033](../adr/proposed/2026-12-30-github-actions-delivery.md)）。原来"空 ECS 跑 `bootstrap-host.sh`、CodeArts 触发"的写法没有启用。

1. 在组长电脑上清空测试环境，连数据库一起删：`docker compose -p campus-test down -v`，`docker ps` 里不再有 `campus-test-*`。
2. GitHub → Actions → `Deploy` → **Run workflow**，环境选 `test`，标签填 main 最新的 7 位提交号。
3. 解说执行器窗口里的步骤：拉镜像 → 在空数据库上迁移、补种子数据 → 启动四个服务和网页入口 → 冒烟检查。
4. 浏览器打开 http://localhost:8081 ，登录 `student`，进入自习室列表；页脚显示四个服务的提交号，和这次运行的一致。
5. 补充：每个 PR 的 `Images` 检查也会在 GitHub 的机器上，从空数据库把整套服务起一遍（`deploy/scripts/replay.sh`）。

## 演示 2：提交触发构建

1. 在分支上把 `apps/m1-seat/src/rooms/room-visibility.ts` 的 `canSeeRoom` 返回值取反，提交并开 PR。
2. 展示 PR 页面底部的 `CI` 变红，打开日志：`room-visibility.spec.ts` 失败，后面的集成测试、构建、端到端测试都没有执行（`scripts/ci.sh` 遇到第一个失败就停）。PR 不会部署到任何环境。
3. 修复、推送，`CI` 转绿，评审通过后合并，`Release` 自动更新测试环境（见 [demo-pipeline.md](../ops/demo-pipeline.md) 第 2 段）。

（演示 3–5 的脚本在对应功能完成后补写。）
