# 家庭电脑 Codex 开发交接

- 更新时间：2026-08-18
- 当前分支：`codex/mobile-lite`
- 功能交接提交：`d11e5e246b99`
- 远端分支：`origin/codex/mobile-lite`
- 办公室工作区：`C:\Users\aiswj08\Documents\daily_stock_analysis`

## 1. 给接手 Codex 的首要指令

1. 完整阅读仓库根目录 `AGENTS.md`，以其中规则为最高项目约束。
2. 先执行 `git status --short` 和 `git rev-parse --short=12 HEAD`；如果家庭电脑已有未提交改动，先停下并向用户说明，不要 `reset`、`stash`、`checkout` 或清理文件。
3. 本轮连续开发成果已经提交并推送到 `origin/codex/mobile-lite`，家庭电脑应从这个分支恢复，不能改用 `main` 代替。
4. `design-qa.md` 是用户文件，不属于当前改动，禁止删除、覆盖或顺手修改。
5. 未经用户明确确认，不执行 `git commit`、`git push`、`git tag` 或生产部署。
6. 修改文件继续使用最小改动原则；前端保持 Mobile Lite、手机优先、扁平简洁，不引入新 UI 库。
7. 部署 Mobile Lite 只能使用 `npm run build:mobile-lite`，禁止用普通 `npm run build` 代替。

## 2. 转移工作区时必须注意

当前成果已推送到用户 fork：`https://github.com/hooper3d/daily_stock_analysis.git` 的 `codex/mobile-lite` 分支。

家庭电脑没有现有仓库时执行：

```powershell
git clone --branch codex/mobile-lite https://github.com/hooper3d/daily_stock_analysis.git
cd daily_stock_analysis
git log --oneline -3
```

日志中必须包含功能交接提交 `d11e5e24`。如果家庭电脑已有仓库，先确认工作区没有需要保留的本地改动，再执行：

```powershell
git fetch origin
git switch codex/mobile-lite
git pull --ff-only origin codex/mobile-lite
```

以下内容不在 Git 中，需要按需单独处理：

- `.env.mobile-lite.local`、模型凭据、Token 和代理配置：通过可信渠道单独复制，禁止提交。
- `.venv/`、`apps/dsa-web/node_modules/`、`static/`、日志和临时缓存：在家庭电脑重新生成。
- `design-qa.md`：用户文件，未提交且不属于本轮项目交接；如用户需要应单独复制。

恢复完成后，以下关键文件必须存在并处于 Git 跟踪状态：

```text
apps/dsa-web/scripts/dev-mobile-lite.mjs
apps/dsa-web/src/components/analysis/
src/services/a_share_data_quality.py
src/services/analysis_grounding.py
tests/test_a_share_data_quality.py
tests/test_analysis_grounding.py
```

## 3. 项目当前定位

这是个人使用的 A 股移动端 Trading 分析与投资助手，核心路径为：

```text
登录 → 自选股 → 手动分析 → 动态查看研判过程 → 建议报告 → 历史报告
                           └→ 市场复盘 / 选股 / 回测
```

产品边界：

- 仅保留 A 股。
- 手机网页 / PWA 优先。
- 用户个人使用，不做多租户和复杂后台。
- 默认使用 Codex CLI 的 `gpt-5.6-terra` 档位，DeepSeek 保留为回退。
- UI 简洁、轻量、弱卡片化，避免大阴影和卡片套卡片。
- 生产站点为 `stock.hooper.ink`。
- `www.hooper.ink` 是用户的博客和导航页，禁止占用或修改。

## 4. 已完成的主要工作

### 4.1 数据层与分析层

- 已接入 A 股增强数据能力，包括行情、基本面、公告、资金面、板块和数据质量追踪。
- 已加入 A 股数据正确性核验、分析输入可用度和事实落地校准。
- 已加强数据源 timeout、fallback、缓存、熔断及来源追踪。
- 已完成 Codex CLI 主模型与 DeepSeek 回退的配置链路。
- 详细审查与阶段记录见：
  - `.claude/reviews/comprehensive-code-review-2026-08-18.md`
  - `.claude/reviews/code-review-closure-2026-08-18.md`
  - `.claude/reviews/stage0-implementation-2026-08-18.md`

### 4.2 Mobile Lite 页面

- 自选、分析、报告、选股、回测四入口已经跑通。
- 已完成自选实时行情、红涨绿跌、建议标签、长按删除和缓存优先。
- 已完成报告页的数据输入、运行诊断、数据追溯和输入可用度展示。
- 已完成浅色 / 深色主题切换，首次访问默认跟随系统。
- 已完成 PWA 安装、缓存和独立窗口支持。

### 4.3 最新分析页改版

新增 `apps/dsa-web/src/components/analysis/AnalysisFunnel.tsx`，分析页改为纵向沙漏：

```text
技术 / 量价 / 筹码 / 基本面 / 新闻 / 板块
                  ↓
             AI 多空研判
                  ↓
              综合研判
                  ↓
              建议报告
```

实现语义：

- 每 2 秒读取真实任务状态和运行流。
- 动态显示模型 ID、真实进度、当前步骤和已运行时间。
- 六个维度展示真实就绪、运行、降级或失败状态，可展开查看完成后的真实摘要。
- 35 秒没有阶段变化时提示“模型仍在计算”。
- 120 秒没有阶段变化时提示任务仍在后台运行，避免用户误以为卡死。
- 新阶段到达后立即清除等待提示。
- 多空依据、综合结论和最终建议只读取实际报告字段，不伪造尚未产生的中间结论。
- 当前任务完成后直接显示新报告，并可进入完整报告详情。

相关文件：

```text
apps/dsa-web/src/components/analysis/AnalysisFunnel.tsx
apps/dsa-web/src/components/analysis/__tests__/AnalysisFunnel.test.tsx
apps/dsa-web/src/pages/mobile/MobileAnalysisPage.tsx
apps/dsa-web/src/pages/mobile/MobileReportsPage.tsx
apps/dsa-web/src/pages/mobile/__tests__/MobilePages.test.tsx
docs/mobile-lite.md
docs/CHANGELOG.md
```

### 4.4 本地热更新

已新增 Mobile Lite 专用开发入口：

```powershell
npm.cmd --prefix apps/dsa-web run dev:mobile-lite
```

端口约定：

- `5173`：用户的另一个项目，禁止占用或停止。
- `8199`：本项目本地 Python API。
- `8200`：本项目 Mobile Lite Vite HMR。

热更新脚本会固定注入 `VITE_MOBILE_LITE=true`，使用 `8200 --strictPort`，并把 `/api` 代理到 `http://127.0.0.1:8199`。

相关文件：

```text
apps/dsa-web/scripts/dev-mobile-lite.mjs
apps/dsa-web/package.json
apps/dsa-web/vite.config.ts
.env.example
docs/mobile-lite.md
```

## 5. 已完成验证

最近一次验证结果：

```text
前端相关测试：4 files / 21 tests passed
后端相关测试：637 passed / 1 skipped；10 个既有 Windows 兼容测试失败
本轮新增 Codex 模型选择测试：2 passed
ESLint：passed
npm run build:mobile-lite：passed
Mobile Lite profile verification：passed
git diff --check：passed
430 × 932 手机断点：无横向溢出
Vite 8200 首页：HTTP 200，包含 /@vite/client
8200 → 8199 API 代理：HTTP 200
```

后端的 10 个失败均位于本轮未修改的 `local_cli_backend` Windows 行为：POSIX 文件权限断言、CRLF 换行、OpenCode 子进程编码和一个 Windows 进程模拟错误映射。新增的 Codex 模型固定与安全校验测试单独通过；接手时不要把这 10 项误判为数据质量或分析沙漏回归。

## 6. 当前已知问题

办公室电脑提交 `300037` 分析时失败，错误包含：

```text
All LLM models failed
DeepseekException
WinError 10013
```

这次失败发生在本地 Windows 的 LLM 网络请求阶段，不能据此判断数据层损坏。办公室环境的网络访问权限或代理阻止了 DeepSeek 请求；前端、任务提交和 API 代理本身已经正常工作。

接手后应先在家庭电脑检查：

1. 本地代理和模型环境是否完整。
2. Codex CLI 是否已登录且可调用。
3. DeepSeek 回退是否能访问。
4. 再用一只股票执行真实分析，观察沙漏动态过程和最终报告。

不要为了消除 `WinError 10013` 直接修改数据层或放宽安全校验。

## 7. 家庭电脑恢复步骤

### 7.1 前端依赖

```powershell
npm.cmd --prefix apps/dsa-web ci
```

### 7.2 Python 环境（需要运行后端时）

不要复制办公室电脑的 `.venv`，在家庭电脑重新创建：

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

然后通过可信渠道放置 `.env.mobile-lite.local`。不要打印其中的密钥，不要提交该文件。

### 7.3 启动 Mobile Lite 后端

在仓库根目录执行：

```powershell
Get-Content -LiteralPath '.env.mobile-lite.local' | ForEach-Object {
  if ($_ -and -not $_.StartsWith('#') -and $_.Contains('=')) {
    $parts = $_.Split('=', 2)
    [Environment]::SetEnvironmentVariable($parts[0].Trim(), $parts[1].Trim(), 'Process')
  }
}
.\.venv\Scripts\python.exe main.py --serve-only
```

后端应监听 `http://127.0.0.1:8199`。

### 7.4 启动前端热更新

另开终端：

```powershell
npm.cmd --prefix apps/dsa-web run dev:mobile-lite
```

浏览器打开：

```text
http://127.0.0.1:8200
```

### 7.5 最低回归验证

```powershell
npm.cmd --prefix apps/dsa-web test -- --run src/components/analysis/__tests__/AnalysisFunnel.test.tsx src/pages/mobile/__tests__/MobilePages.test.tsx
npm.cmd --prefix apps/dsa-web run lint
npm.cmd --prefix apps/dsa-web run build:mobile-lite
git diff --check
```

## 8. 建议的下一步顺序

1. 确认家庭电脑位于 `codex/mobile-lite`，最近日志包含 `d11e5e24`，关键源码完整。
2. 启动 `8199 + 8200`，确认 Mobile Lite 热更新正常。
3. 修复或配置家庭电脑的 Codex CLI / DeepSeek 网络链路，不先改业务数据层。
4. 提交一只真实股票分析，重点验收：
   - 模型名称是否准确。
   - 进度和当前环节是否持续变化。
   - 长推理期间是否显示存活提示。
   - 六个维度完成后是否能展开真实结果。
   - 多空研判和建议报告是否来自本次任务。
5. 验收完成后再决定是否部署到 `stock.hooper.ink`。
6. 用户明确确认前不要提交、推送或部署。

## 9. 回滚边界

本轮没有数据库迁移要求。分析沙漏可通过撤销以下前端范围回滚：

```text
apps/dsa-web/src/components/analysis/
apps/dsa-web/src/pages/mobile/MobileAnalysisPage.tsx
apps/dsa-web/src/pages/mobile/MobileReportsPage.tsx
```

热更新入口可通过撤销以下文件中的对应改动回滚：

```text
apps/dsa-web/scripts/dev-mobile-lite.mjs
apps/dsa-web/package.json
apps/dsa-web/vite.config.ts
```

禁止用 `git reset --hard` 或批量删除工作区完成回滚。
