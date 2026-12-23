# DeepSeek 风格聊天助手

React + FastAPI + MySQL 实现的类 DeepSeek 对话应用：登录注册、会话管理（列表 / 新建 / 重命名 / 删除）、深度思考、联网搜索、Flash / V4 Pro 模型切换、SSE 流式输出。

文档：[需求规格 `docs/spec.md`](docs/spec.md) ｜ [开发计划 `docs/plan.md`](docs/plan.md) ｜ [技术设计 `docs/design.md`](docs/design.md)

## 目录

```
backend/   FastAPI + SQLAlchemy(async) + MySQL
frontend/  React 19 + Vite + TypeScript + Tailwind v4 + Zustand
e2e/       Playwright 端到端脚本（用系统 Chrome，配合 mock 上游）
docs/      规格 / 计划 / 设计文档
docker-compose.yml  一键起 mysql + backend + frontend
```

## Docker 一键部署

```bash
# 1. 准备 backend/.env（至少填 LLM_API_KEY；DATABASE_URL 由 compose 覆盖，无需改）
cd backend && cp .env.example .env

# 2. 构建并启动（mysql + backend + frontend/nginx）
cd .. && docker compose up -d --build

# 3. 访问 http://localhost:8080 （8080 被占用时：WEB_PORT=8081 docker compose up -d）
```

- `backend/Dockerfile`：`python:3.12-slim`，非 root 用户运行 uvicorn，带 `/api/health` 健康检查。
- `frontend/Dockerfile`：多阶段构建，`node:22-alpine` 编译 → `nginx:1.27-alpine` 托管 `dist`，
  `frontend/nginx.conf` 把 `/api/` 反代到 `backend:8000` 并关闭 `proxy_buffering`（SSE 流式必需）、
  配置 SPA 回退与 `/assets/` 长缓存。
- MySQL 数据存在命名卷 `mysql_data`，默认账号 `chat/chat`（可用 `MYSQL_PASSWORD` 覆盖）。
- 容器内前后端同源，无需 CORS；`backend/.env` 的 `DATABASE_URL` 会被 compose 的 `environment` 覆盖为 `mysql:3306`。

## 快速开始

### 1. 准备 MySQL

MySQL 5.7+ / 8.0 均可。后端启动时会自动 `CREATE DATABASE IF NOT EXISTS deepseek_chat` 并建表（账号需有建库权限；没有的话手动建库即可）。

### 2. 启动后端

```bash
cd backend
python -m venv .venv
.venv/Scripts/python -m pip install -r requirements.txt   # macOS/Linux: .venv/bin/python

cp .env.example .env      # 然后填入 LLM_API_KEY / TAVILY_API_KEY / JWT_SECRET
.venv/Scripts/python -m uvicorn app.main:app --reload --port 8000
```

`.env` 关键项：

| 变量 | 说明 |
|---|---|
| `DATABASE_URL` | `mysql+aiomysql://user:pass@host:3306/deepseek_chat?charset=utf8mb4` |
| `JWT_SECRET` | 建议 32 位以上随机串 |
| `LLM_API_KEY` | DeepSeek 官方 API Key（https://platform.deepseek.com ） |
| `LLM_MODEL_FLASH` / `LLM_MODEL_PRO` | 默认 `deepseek-flash` / `deepseek-v4-pro` |
| `LLM_REASONING_EFFORT` | 思考强度 `low` / `high` / `max` |
| `SEARCH_PROVIDER` | 搜索服务：`deepseek`（默认，用 DeepSeek 官方 Search API，复用 `LLM_API_KEY`，无需额外 Key）或 `tavily` |
| `TAVILY_API_KEY` | 仅 `SEARCH_PROVIDER=tavily` 时需要（https://tavily.com ） |

### 3. 启动前端

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173 ，/api 由 Vite 代理到 127.0.0.1:8000
```

## 核心实现说明

- **SSE**：`POST /api/chat/completions` 返回 `text/event-stream`，事件：`message_start` / `search_status` / `search_results` / `reasoning` / `content` / `title` / `done` / `error`。前端用 `fetch` + `ReadableStream` 解析，`AbortController` 实现「停止生成」，后端捕获断开后把已生成内容落库（`status=stopped`）。
- **深度思考**：DeepSeek 官方用 `extra_body={"thinking": {"type": "enabled"|"disabled"}}` 开关，`delta.reasoning_content` 单独推送并存入 `messages.reasoning_content`。
- **联网搜索**：DeepSeek 官方 Search API（`/v1/tools/search`，默认）搜 top 5 → 推送来源卡片 → 摘要拼为 system 上下文让模型带 `[1][2]` 引用作答；搜索失败自动降级为直接回答。可切换为 Tavily。
- **Markdown 流式渲染**：正文每个增量用 rAF 合并后交给 `react-markdown` 重新渲染，标题/列表/表格/代码块/公式边生成边显示；未闭合代码块自动补全闭合。
- **模型切换**：前端只认逻辑名 `flash` / `v4-pro`，后端在 `app/config.py` 映射到上游模型名；切换只更新会话的 `model` 字段，下一条消息生效。
- **认证**：access token（JWT，30 分钟，localStorage）+ refresh token（httpOnly cookie，7 天，自动轮换），前端 `apiFetch` 收到 401 自动刷新并重试。
- **会话标题**：首轮回复结束后用 Flash 非流式生成 ≤15 字标题，并通过 `title` 事件推送更新侧边栏。

## 测试

```bash
# 后端单测（需要本地 MySQL，会使用独立的 deepseek_chat_test 库）
cd backend && .venv/Scripts/python -m pytest tests -q

# 无真实 API Key 的全链路联调：启动 mock 上游（模拟 DeepSeek 对话与 Search API）+ 后端指向 mock + 浏览器 E2E
cd backend
.venv/Scripts/python -m uvicorn tests.mock_upstream:app --port 8010
LLM_BASE_URL=http://127.0.0.1:8010/v1 LLM_API_KEY=test \
  .venv/Scripts/python -m uvicorn app.main:app --port 8000
cd ../e2e && npm install && node flow.mjs    # 截图输出到 e2e/shots/

# 真实 DeepSeek 联调（需要 backend/.env 配好真实 key，前后端均已启动）
cd e2e && node real-flow.mjs   # 校验联网搜索来源与 Markdown 流式渲染

```
