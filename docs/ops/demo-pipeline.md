# 演示视频：交付流水线

> 录"提交 → 检查 → 测试环境 → 批准 → 生产环境 → 回滚"这一段用。背景见 [ADR-0033](../adr/proposed/2026-12-30-github-actions-delivery.md)，流水线说明见 [release.md](release.md)。
>
> 时间是 2026-12-30 实测的：GitHub 上构建、重放、上传镜像约 6 分钟；组长电脑拉新镜像要几分钟，镜像已经在本地时部署约 3 分钟。等待的部分录完剪掉。

## 录制前准备

1. Docker Desktop 开着，`docker ps` 里能看到 `campus-prod-*` 和 `campus-test-*`。
2. 执行器窗口开着：双击 `%USERPROFILE%\actions-runner\run.cmd`，窗口里出现 `Listening for Jobs`。GitHub 仓库 Settings → Actions → Runners 里显示 Idle。
3. 生产环境是 `v0.1.0`：打开 http://localhost:8080 ，页脚四个服务都是 `…@v0.1.0`。
4. 演示账号的密码在 `%USERPROFILE%\campus-space-envs\production\.env` 的 `SEED_DEMO_PASSWORD` 里。**不要拍到这个文件。**
5. 浏览器提前开好这几个标签页：仓库的 Pull requests、Actions、http://localhost:8081、http://localhost:8080。
6. 内存不够时，先关掉不用的程序；开发环境（`pnpm dev`）录制时用不到，可以先停。

## 第 1 段：每个 PR 自动检查（约 1 分钟）

1. 打开一个 PR，比如 RBAC 的 #21，拉到底部，指给观众看 `CI` 和 `Images` 两项检查。
2. 点 `CI` 的详情，展示检查、单元测试、集成测试、构建、端到端测试的日志和测试数量。
3. 点 `Images` 的详情，展示 `replay: ok` 和 `smoke: student signed in and sees 3 rooms`，说明镜像在空数据库上完整起过一遍。
4. 讲一句：检查结果只显示、不拦合并，这是组长定的。

## 第 2 段：合并到 main，测试环境自动更新（约 2 分钟，等待剪掉）

1. 合并一个 PR（方式选 "Create a merge commit"）。
2. Actions → `Release`，打开这次运行，展示流程图：`build, replay, push images` → `deploy-test`。
3. 讲清楚：镜像在 GitHub 的机器上构建、重放，通过了才上传；部署是这台电脑上的执行器做的。切到执行器窗口，能看到它在跑。
4. 部署完刷新 http://localhost:8081 ，页脚的提交号和这次合并的提交号一样。

## 第 3 段：打版本号，批准后上生产（约 3 分钟，等待剪掉）

1. 在 main 上打 `v0.2.0` 并推送：
   ```bash
   git switch main && git pull
   git tag -a v0.2.0 -m "v0.2.0: RBAC"
   git push origin v0.2.0
   ```
2. Actions → `Release`，打开 `v0.2.0` 这次运行。镜像传完以后，`deploy-production` 显示 **Waiting**，讲一句：生产环境必须人批准。
3. （不录）趁等批准的时候，把镜像先拉到本地，部署时就不用等下载：
   ```bash
   for app in platform m1-seat m2-room m3-repair web; do docker pull ghcr.io/fangr16/campus-space-$app:v0.2.0; done
   ```
4. 点 **Review deployments** → 勾选 `production` → **Approve and deploy**。
5. 部署完刷新 http://localhost:8080 ，页脚变成 `…@v0.2.0`。用 admin 登录，展示 v0.2.0 新加的功能（RBAC 的角色继承、互斥角色、权限变更记录）。

## 第 4 段：回滚（约 2 分钟，等待剪掉）

1. Actions → `Deploy` → **Run workflow**：环境选 `production`，标签填 `v0.1.0`，点运行。
2. 同样要批准：**Review deployments** → **Approve and deploy**。
3. 部署完刷新 http://localhost:8080 ，页脚回到 `…@v0.1.0`，权限变更记录这些 v0.2.0 才有的页面没有了。讲一句：回滚只换镜像，数据库结构不回退，所以迁移只加不删。
4. 在组长电脑上打开 `%USERPROFILE%\campus-space-envs\production\releases.log`，展示每次部署的时间、版本和结果。

## 第 5 段：从版本追溯到提交（约 1 分钟）

1. 页脚显示的提交号，在 GitHub 上搜索或打开 `https://github.com/fangr16/campus-space/commit/<提交号>`，能看到这次包含哪些改动。
2. 打开仓库的 Tags，`v0.1.0`、`v0.2.0` 各指向一个提交。
3. 打开 [release.md](release.md) 的发布记录，每次发布包含哪些 PR 都写在里面。

## 录完以后

- 在 [release.md](release.md) 的发布记录里补上 `v0.2.0` 和回滚这两行。
- 想把生产环境留在新版本，就再跑一次 `Deploy`，标签填 `v0.2.0`。
- 不用了就关掉执行器窗口。之后合并到 main，部署测试环境的任务会在 GitHub 上排队：24 小时内打开窗口会接着跑，超过 24 小时会失败，要用时在 Actions 里重跑。
