# 环境

> 2026-12-30 起按 [ADR-0033](../adr/proposed/2026-12-30-github-actions-delivery.md) 改用 GitHub：测试和生产两套环境都跑在组长电脑的 Docker 里，由 GitHub Actions 通过这台电脑上的自托管执行器部署。原来的华为云 ECS 方案（[ADR-0004](../adr/implemented/2026-10-25-hosting-and-pipeline.md)、[codearts-setup.md](codearts-setup.md)）没有启用，文件保留。

## 拓扑

```
组长电脑（Windows + Docker Desktop）
├─ 测试环境 campus-test  :8081 ─┐
└─ 生产环境 campus-prod  :8080 ─┤ 每套都是：nginx(web 镜像) ─┬─ platform :3000
                                │                              ├─ m1-seat  :3000
                                │                              ├─ m2-room  :3000
                                │                              ├─ m3-repair:3000
                                │                              └─ PostgreSQL 16（schema: platform / m1 / m2 / m3）
                                └ 两套同构，只有 .env、端口和 IMAGE_TAG 不同，数据库各自独立
开发环境 = 本机 docker compose 起 PostgreSQL + 本机进程跑服务与 Vite
```

| 环境 | 入口 | 数据库 | 部署方式 | 谁能发 |
|---|---|---|---|---|
| 开发（本机） | http://localhost:5180 | Docker `campus-space-db-1`，宿主端口 55432 | `pnpm dev` | 每人 |
| 测试 | http://localhost:8081 | 容器 `campus-test-db-1` | 合并到 `main` 后 `Release` 自动部署，`IMAGE_TAG` = 7 位提交号 | 流水线 |
| 生产 | http://localhost:8080 | 容器 `campus-prod-db-1` | 打 `v*` 标签后，组长在 GitHub 上批准才部署，`IMAGE_TAG` = 版本号 | 组长批准 |

- 执行器装在组长电脑的 `%USERPROFILE%\actions-runner`，运行 `run.cmd` 的窗口开着才会部署。它只在演示和录制时开着；PR 永远不会用到它。
- 两套环境的配置和密钥在 `%USERPROFILE%\campus-space-envs\{test,production}\.env`，由 `deploy/scripts/init-env.sh` 生成，不进仓库。同一目录下的 `releases.log` 记录每次部署，`.current-tag` 是正在运行的版本。
- 镜像在 `ghcr.io/fangr16/campus-space-<服务>`，随仓库公开，拉取不用登录。

## 本机开发

```bash
corepack enable && pnpm install
cp .env.example .env          # 端口与密钥都是开发用值
pnpm db:up                    # PostgreSQL 16，宿主端口 55432（5432/5433 常被本机已装的 PG 占用）
pnpm db:migrate && pnpm db:seed
pnpm dev                      # 四个服务 + Vite(5180)
```

单独跑：`pnpm --filter @campus/m1-seat dev`。Swagger：`http://localhost:3011/api/m1/docs`（非 production 下开启）。

### 演示账号（种子数据）

| 用户名 | 密码 | 角色 | 院系 |
|---|---|---|---|
| admin | Campus@2026 | admin | — |
| student | Campus@2026 | student | CS |
| manager | Campus@2026 | room_manager, approver | CS |
| maintainer | Campus@2026 | maintainer | — |

演示账号是**可选项**：只有 `SEED_DEMO_USERS=true` 才创建（`.env.example` 默认开启，部署模板默认关闭）；生产模式下开启时还必须设置 `SEED_DEMO_PASSWORD`，否则种子脚本拒绝运行。密码由 `SEED_DEMO_PASSWORD` 覆盖。

组长电脑上的测试和生产环境为了演示都开了演示账号，用户名同上，密码是 `init-env.sh` 随机生成的，只写在两个 `.env` 的 `SEED_DEMO_PASSWORD` 里。仓库是公开的，这个密码不要写进代码、文档或 PR。

### 端口

| 用途 | 端口 | 变量 |
|---|---|---|
| platform / m1 / m2 / m3 | 3001 / 3011 / 3012 / 3013 | `PLATFORM_PORT` 等 |
| web (Vite) | 5180 | `WEB_PORT` |
| PostgreSQL（宿主映射） | 55432 | `POSTGRES_PORT` |
| 生产环境 / 测试环境（nginx） | 8080 / 8081 | 各自 `.env` 的 `HTTP_PORT` |
| 空库重放（`replay.sh`，用完即删） | 18080 | `REPLAY_PORT` |

### 已知的本机问题

| 现象 | 原因 | 处理 |
|---|---|---|
| `P1000: Authentication failed` | 5432/5433 上是本机原生 PostgreSQL，不是 Docker 的 | 用 55432（已是默认） |
| Vite 报端口占用 | 本机其它项目占用 | 改 `.env` 的 `WEB_PORT`，并同步 e2e 的 `E2E_BASE_URL` |
| `prisma generate` 报 `EPERM ... query_engine-windows.dll.node` | 正在运行的服务进程（`pnpm dev`）占用了生成的查询引擎文件 | 先停掉 `pnpm dev` 再跑 `pnpm generate` / `pnpm test`；CI 环境没有常驻进程，不受影响 |
| 浏览器报 contracts 没有导出，或 contracts 改动后页面空白 | 工作区包是 CommonJS 产物，预打包副本在重建后会过期 | `vite.config.ts` 已把 `@campus/contracts` 别名到源码 `packages/contracts/src`，开发服务器直接编译源码，无需预打包 |

## 环境变量

以 `.env.example` 为准。生产必须替换：`POSTGRES_PASSWORD`、`JWT_SECRET`、`INTERNAL_SERVICE_TOKEN`；组长电脑上的两套环境由 `init-env.sh` 随机生成。`GIT_SHA`、`GIT_TAG`、`BUILD_TIME` 由镜像构建写入，不手填。
