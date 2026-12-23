# 开发计划（Plan）

> 版本：v1.1 ｜ 更新日期：2026-12-23
> 关联：需求规格 [`spec.md`](spec.md) ｜ 技术设计 [`design.md`](design.md)

## 1. 开发方式

采用 vibe coding 节奏：**规格（spec）→ 设计（design）→ 计划（plan）→ 增量实现 → 每个里程碑自动化验证（单测 / 浏览器 E2E）**。每个里程碑结束都保持可运行、可演示。

## 2. 里程碑总览

| 阶段 | 内容 | 状态 | 验证方式 |
|---|---|---|---|
| M0 脚手架 | 前后端工程、自动建库建表、Vite 代理、CORS | ✅ 完成 | `/api/health` 200 |
| M1 认证 | 注册 / 登录 / refresh 轮换 / 退出 / 路由守卫 | ✅ 完成 | 单测 + E2E |
| M2 会话 CRUD | 列表、新建、重命名、删除、切换恢复、越权隔离 | ✅ 完成 | 单测 + E2E |
| M3 流式对话 | SSE 事件流、前端流式解析、落库、停止生成 | ✅ 完成 | 单测 + E2E + 真实上游 |
| M4 深度思考 | 思考开关、思考块流式展示与折叠、落库 | ✅ 完成 | 单测 + E2E + 真实上游 |
| M5 联网搜索 | 搜索 provider 接入、来源卡片、RAG 拼装、失败降级 | ✅ 完成（v1.1 改用 DeepSeek 官方 Search API） | 单测 + E2E + 真实上游 |
| M6 模型切换 | Flash / V4 Pro 切换、会话记忆、消息标签 | ✅ 完成 | 单测 + E2E + 真实上游 |
| M7 打磨 | Markdown 渲染（GFM/KaTeX/代码复制）、标题生成、回到底部、响应式 | ✅ 完成 | E2E + 真实上游 |
| M8 文档与回归 | spec / plan / design / README、测试补齐 | ✅ 完成 | 文档走查 + 全量测试 |
| M9 部署 | 生产 Dockerfile + nginx 反代 + compose 一键起 | ✅ 完成（v1.3） | 镜像构建 + 容器内真实联调 E2E |

## 3. 任务分解

### M0–M2 基础设施与认证/会话（已完成）
- [x] FastAPI 工程结构：`config / database / models / schemas / deps / api / services`
- [x] MySQL 自动建库（`ensure_database_exists`）+ `create_all`；表强制 InnoDB + utf8mb4；email 索引长度兼容 MySQL 5.7
- [x] bcrypt 密码哈希、JWT access(30min) + refresh(7d, httpOnly cookie, 刷新轮换)
- [x] 前端 `apiFetch`：401 自动 refresh 重试；无 token 时直接走 refresh cookie
- [x] 会话 REST：GET 列表 / POST 新建 / GET 详情 / PATCH 重命名与模型 / DELETE

### M3–M6 对话核心（已完成）
- [x] `POST /api/chat/completions` SSE：`message_start / search_status / search_results / reasoning / content / title / done / error`
- [x] 断连/停止：捕获取消，`asyncio.shield` 落库 `stopped`
- [x] 上游封装 `llm_service`：DeepSeek 官方 OpenAI 兼容协议，`deepseek-flash` / `deepseek-v4-pro`，思考开关走 `extra_body.thinking`
- [x] 思考：`delta.reasoning_content` 独立事件 + 落库；前端 `ThinkingBlock` 自动展开/折叠
- [x] 搜索：`search_service.web_search` 按 `SEARCH_PROVIDER` 分派（`deepseek` 默认 / `tavily`）；RAG 上下文 + `[n]` 引用要求；失败降级
- [x] 标题：首轮结束后 Flash 非流式生成，`title` 事件推送
- [x] 模型切换：`setModel` 同步 PATCH 会话，白名单校验

### M7 前端体验（已完成）
- [x] Markdown 流式渲染：每帧（rAF 合并）把增量内容交给 `react-markdown` 重新渲染
- [x] GFM 表格/任务列表、KaTeX 公式、highlight.js 代码高亮 + 语言标签 + 复制
- [x] 流式中未闭合代码块自动补全闭合围栏；`rehype-sanitize` 白名单消毒
- [x] 空状态引导与建议问题、回到底部按钮、移动端抽屉侧边栏、删除确认弹窗

### M8 文档与回归（已完成）
- [x] `docs/spec.md` 需求规格说明书
- [x] `docs/plan.md` 本文件
- [x] `docs/design.md` 技术设计（同步 Search API、模型名）
- [x] `README.md` 启动与测试说明
- [x] 测试：后端 pytest 7 项；mock 上游 E2E；真实上游联调脚本 `e2e/real-flow.mjs`

### M9 部署（已完成，v1.3）
- [x] `backend/Dockerfile`：python:3.12-slim，非 root 用户，uvicorn，HEALTHCHECK `/api/health`
- [x] `frontend/Dockerfile`：多阶段（node:22-alpine 构建 → nginx:1.27-alpine 托管）
- [x] `frontend/nginx.conf`：SPA 回退、`/api/` 反代、`proxy_buffering off`（SSE）、600s 读超时、静态资源长缓存
- [x] `docker-compose.yml`：mysql 8.0（utf8mb4 + healthcheck + 命名卷）+ backend（复用 `backend/.env`，`DATABASE_URL` 指向 `mysql`）+ frontend（`WEB_PORT` 默认 8080）
- [x] 验证：`docker compose build` 成功；`docker compose up` 后经 nginx 入口跑通真实 DeepSeek 联调（流式 Markdown 中间态 22 个、联网搜索 5 条来源），SSE 未被缓冲

## 4. 测试计划

| 层级 | 工具 | 覆盖 | 命令 |
|---|---|---|---|
| 后端单测/接口测试 | pytest + httpx ASGITransport | 认证、refresh、会话 CRUD 与隔离、思考+搜索 SSE、搜索失败降级、上游异常落库、搜索结果映射 | `cd backend && .venv/Scripts/python -m pytest tests -q` |
| 浏览器 E2E（mock 上游） | playwright-core + 系统 Chrome + `tests/mock_upstream.py` | 全流程 UI 交互（注册→对话→重命名→删除→刷新→停止→退出→登录） | `cd e2e && node flow.mjs` |
| 真实上游联调 | playwright-core | 真实 DeepSeek：联网搜索来源与引用、Markdown 流式渲染（采样 DOM 校验中间态） | `cd e2e && node real-flow.mjs` |

**Markdown 流式渲染验证结论（2026-12-23，真实 DeepSeek Flash）**：对同一回答流式采样 35 次，得到 12 个内容增长中的中间态，其中 10 个中间态 DOM 已含 `<li>` / `<strong>` / `<table>` / 代码块等渲染结果（例如 2204ms 时已出现第 1 个 `<li>`，2462ms 时已有 3 个 `<li>`），确认是边生成边渲染 Markdown，而非结束后一次性渲染。

## 5. 风险与应对

| 风险 | 影响 | 应对 |
|---|---|---|
| 上游支持的两模型差异（如 V4 Pro 不支持服务端内置 web_search 工具） | 联网搜索不可用 | 采用对模型无差别的独立 Search API（`/v1/tools/search`）做 RAG，Flash / V4 Pro 均可用 |
| 搜索服务异常 | 回答中断 | 捕获 `SearchError`，推送降级提示后继续回答；问题与答案照常落库 |
| 上游慢/断流 | 体验差/数据丢失 | 180s 超时；断连时 `asyncio.shield` 保存已生成部分；遗留 `streaming` 记录按 `stopped` 展示 |
| MySQL 5.7 默认 MyISAM / 索引长度限制 | 建表失败或外键失效 | 表显式 InnoDB + utf8mb4，email 列 191 |
| SSE 被反向代理缓冲 | 无法流式 | 响应头 `X-Accel-Buffering: no`，nginx 配置 `proxy_buffering off` |
| 流式渲染性能 | 高频重渲染卡顿 | rAF 合并刷新 + `Markdown` 组件 memo |

## 6. 变更记录

| 版本 | 日期 | 变更 |
|---|---|---|
| v1.0 | 2026-12-23 | 初始实现：认证、会话、流式对话、深度思考、Tavily 联网搜索、模型切换 |
| v1.3 | 2026-12-23 | 新增前后端 Dockerfile、nginx 配置、docker-compose.yml 并完成容器内真实联调验证 |
| v1.2 | 2026-12-23 | 模型切换 / 深度思考 / 联网搜索三个控件从顶栏移到输入框底部工具栏（桌面端不再显示顶栏，仅移动端保留菜单栏） |
| v1.1 | 2026-12-23 | 联网搜索默认改为 DeepSeek 官方 Search API（`/v1/tools/search`，复用 DeepSeek Key，修复 Tavily 占位 Key 导致搜索不可用）；保留 Tavily 为可选项；补充 spec / plan 文档；确认并验证 Markdown 流式渲染；认证启动流程减少无效 401 |
