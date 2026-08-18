# 个人移动精简版

个人移动精简版面向单用户手机网页部署，只保留 A 股分析的核心闭环：登录、自选股、手动分析、历史报告、A 股市场复盘、选股与回测。

## 功能边界

- 仅接受沪深北 A 股代码；港股、美股及其他市场请求会返回 `unsupported_market`。
- 每次手动分析一只股票，不开放批量分析与 Agent 策略。
- 市场复盘固定为中国市场，分析与复盘均不发送通知。
- 不公开 Agent、系统设置、用量、组合、预警、决策信号和情报 API。
- Web 端采用独立的移动布局，不沿用完整版本的侧栏、特效和重卡片样式。

## 移动端操作

底部导航按用户任务拆分为四个入口：

- `自选`：管理需要跟踪的股票，并直接进入分析或最新报告。
- `分析`：提交单只 A 股分析和大盘复盘；仅在任务运行时显示进度和本次请求的生成模型，并直接展示个股报告与大盘复盘历史。
- `选股`：选择策略并运行 A 股筛选，手机端不再显示多市场选择。
- `回测`：使用 1 / 5 / 10 日快速窗口，其他参数收起到高级设置。

报告正文优先展示结论、策略和资讯；数据上下文、运行诊断和追溯信息收起在“数据与运行详情”中。

个股分析运行时采用纵向沙漏展示真实任务流：多维输入、AI 多空研判、综合校验和建议报告依次收束。页面每 2 秒读取任务状态和运行流，持续更新进度、当前步骤、模型名称、已运行时间及各维度就绪状态；超过 35 秒没有阶段变化时会明确提示模型仍在计算，超过 120 秒则提示任务仍在后台运行，避免把长时间推理误判为页面卡死。分析完成后，各维度切换为可展开的真实报告摘要，不生成虚假的中间结论。

首次访问默认跟随设备外观；页面顶部的太阳/月亮图标可直接在浅色与深色之间切换，用户主动选择后会在当前浏览器中保留。

## 配置

后端运行环境：

```env
MOBILE_LITE_MODE=true
API_DOCS_ENABLED=false
ADMIN_AUTH_ENABLED=true
WEBUI_ENABLED=true
WEBUI_HOST=127.0.0.1
WEBUI_PORT=8100
MARKET_REVIEW_REGION=cn
GENERATION_BACKEND=codex_cli
GENERATION_FALLBACK_BACKEND=litellm
LOCAL_CLI_HTTPS_PROXY=http://127.0.0.1:10808
LITELLM_MODEL=deepseek/deepseek-v4-pro
LITELLM_FALLBACK_MODELS=deepseek/deepseek-v4-flash
```

精简模式会强制关闭定时任务和飞书/钉钉流式机器人，并强制启用内置选股能力；无需再通过完整设置页切换这些功能。

前端构建必须使用仓库内的固定入口：

```bash
cd apps/dsa-web
npm run build:mobile-lite
```

该命令由仓库脚本显式注入 `VITE_MOBILE_LITE=true`，不依赖未跟踪的 `.env.mobile-lite` 文件，并在构建结束后同时校验 `static/build-info.json` 的 profile 和实际编译开关；校验失败时不得上传产物。不要使用通用的 `npm run build` 部署移动精简版。

Mobile Lite 使用独立应用入口，只引入自选、分析、报告、选股、回测与登录页面。构建校验还会检查产物中不存在设置、聊天、持仓、预警、决策信号、用量和完整首页等页面 chunk，避免运行时隐藏路由但仍把完整产品代码发布到手机端。

本地开发可启用 Mobile Lite 热更新，后端保持监听 `127.0.0.1:8199`，另开终端运行：

```bash
npm --prefix apps/dsa-web run dev:mobile-lite
```

前端固定使用 `http://127.0.0.1:8200`，并将 `/api` 代理到 `http://127.0.0.1:8199`；端口被占用时会直接失败，不会自动占用其他项目的端口。React 组件和样式修改会通过 Vite HMR 自动更新，必要时手动刷新即可。需要修改代理地址时，可在启动命令前设置 `DSA_WEB_DEV_API_TARGET`。

使用 Docker 构建移动版时传入 `--build-arg DSA_WEB_PROFILE=mobile-lite`；CI 会同时验证完整模式和 Mobile Lite 构建。

示例部署由已登录的 Codex CLI 负责主生成，LiteLLM 在 CLI 执行失败时回退到 `deepseek-v4-pro`，`deepseek-v4-flash` 再作为 DeepSeek 同厂商回退。`LOCAL_CLI_HTTPS_PROXY` 只在 Codex 所在运行节点确需本机代理时配置，且代理必须仅监听 loopback；不需要代理时留空。数据源配置 `TUSHARE_TOKEN`。登录凭据、代理配置和密钥只保存在服务器私有目录或 `.env`，不要提交到仓库。

## 启动建议

云服务器使用 Python 虚拟环境与 systemd 运行 `python main.py --serve-only`，监听 `127.0.0.1:8100`，再由 Nginx 反向代理。生产环境必须启用 HTTPS 并将 HTTP 重定向至 HTTPS；`API_DOCS_ENABLED=false` 用于关闭公开的 OpenAPI 文档。应用响应会补充 CSP、HSTS（HTTPS）、防嵌入和内容类型等安全头。

切换精简模式后需要重启后端；移动版前端统一通过 `npm run build:mobile-lite` 重新构建。

## 安装为手机应用

网页无法通过 CSS 或 JavaScript 隐藏 Safari、微信、Codex 等浏览器或内嵌 WebView 自身的返回/前进工具栏。需要无浏览器控件的使用体验时，应将 `https://stock.hooper.ink` 安装到主屏幕，并从主屏幕图标打开：

- iPhone/iPad：使用 Safari 打开，点击“分享” -> “添加到主屏幕”。
- Android：使用 Chrome 打开，选择“安装应用”或“添加到主屏幕”。
- 微信等内嵌浏览器：先选择“在浏览器中打开”，再执行安装；直接留在内嵌浏览器中仍会显示宿主的系统控件。

安装后的应用使用 Manifest 的 `standalone` 显示模式，不显示普通浏览器地址栏和返回/前进工具栏。Service Worker 只缓存应用外壳、版本化前端资源和图标，不缓存 `/api/*`、股票行情、分析结果或登录接口；断网时可显示已缓存外壳，但分析和数据刷新仍需要网络。

服务端对带哈希的 `/assets/*` 使用长期 immutable 缓存，对 `index.html`、`build-info.json`、Manifest 和 Service Worker 强制重新验证。每次发布使用 Git revision 区分 PWA 缓存，激活新版本后会删除旧版本缓存。
