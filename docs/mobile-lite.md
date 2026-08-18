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
- `分析`：提交单只 A 股分析和大盘复盘；仅在任务运行时显示进度，并直接展示个股报告与大盘复盘历史。
- `选股`：选择策略并运行 A 股筛选，手机端不再显示多市场选择。
- `回测`：使用 1 / 5 / 10 日快速窗口，其他参数收起到高级设置。

报告正文优先展示结论、策略和资讯；数据上下文、运行诊断和追溯信息收起在“数据与运行详情”中。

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

使用 Docker 构建移动版时传入 `--build-arg DSA_WEB_PROFILE=mobile-lite`；CI 会同时验证完整模式和 Mobile Lite 构建。

模型仅配置 DeepSeek；完整报告以 `deepseek-v4-pro` 为主，`deepseek-v4-flash` 仅作同厂商回退。数据源配置 `TUSHARE_TOKEN`。密钥只写入服务器私有 `.env`，不要提交到仓库。

## 启动建议

云服务器使用 Python 虚拟环境与 systemd 运行 `python main.py --serve-only`，监听 `127.0.0.1:8100`，再由 Nginx 反向代理。生产环境必须启用 HTTPS 并将 HTTP 重定向至 HTTPS；`API_DOCS_ENABLED=false` 用于关闭公开的 OpenAPI 文档。应用响应会补充 CSP、HSTS（HTTPS）、防嵌入和内容类型等安全头。

切换精简模式后需要重启后端；移动版前端统一通过 `npm run build:mobile-lite` 重新构建。
